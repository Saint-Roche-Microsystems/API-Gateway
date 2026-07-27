import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { sign } from 'jsonwebtoken';
import { JwtAuthGuard } from './jwt-auth.guard';
import { RevokedTokenStore } from './revoked-token.store';

describe('JwtAuthGuard', () => {
  const secret = 'test-secret';
  let guard: JwtAuthGuard;
  let reflector: Reflector;
  let revokedJtis: Set<string>;

  const configService = {
    get: (key: string) => {
      if (key === 'JWT_SECRET') return secret;
      if (key === 'JWT_ALGORITHM') return 'HS256';
      return undefined;
    },
  } as ConfigService;

  function contextWithAuthHeader(
    authorization?: string,
    request?: {
      headers: { authorization?: string };
      user?: unknown;
      method?: string;
      path?: string;
    },
  ): ExecutionContext {
    const req = request ?? {
      headers: { authorization },
      method: 'GET',
      path: '/protected-sample',
    };
    return {
      switchToHttp: () => ({
        getRequest: () => req,
      }),
      getHandler: () => ({}),
      getClass: () => ({}),
    } as unknown as ExecutionContext;
  }

  // Store falso: los tests de revocación no necesitan un Redis real, solo la
  // capacidad de responder "este jti está revocado".
  const revokedTokenStore = {
    isRevoked: (jti: string) => Promise.resolve(revokedJtis.has(jti)),
  } as RevokedTokenStore;

  beforeEach(() => {
    reflector = new Reflector();
    revokedJtis = new Set<string>();
    guard = new JwtAuthGuard(configService, reflector, revokedTokenStore);
  });

  it('rechaza la request cuando no hay header Authorization', async () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(false);
    const context = contextWithAuthHeader(undefined);
    await expect(guard.canActivate(context)).rejects.toThrow(UnauthorizedException);
  });

  it('rechaza un token con firma inválida', async () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(false);
    const token = sign({ sub: 'user-1', role: 'user' }, 'otro-secret', {
      algorithm: 'HS256',
    });
    const context = contextWithAuthHeader(`Bearer ${token}`);
    await expect(guard.canActivate(context)).rejects.toThrow(UnauthorizedException);
  });

  it('rechaza un token expirado', async () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(false);
    const token = sign({ sub: 'user-1', role: 'user' }, secret, {
      algorithm: 'HS256',
      expiresIn: -10,
    });
    const context = contextWithAuthHeader(`Bearer ${token}`);
    await expect(guard.canActivate(context)).rejects.toThrow(UnauthorizedException);
  });

  it('permite continuar y adjunta el payload en request.user cuando el token es válido', async () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(false);
    const token = sign({ sub: 'user-1', role: 'admin' }, secret, {
      algorithm: 'HS256',
      expiresIn: '15m',
    });
    const request: {
      headers: { authorization: string };
      user?: unknown;
      method: string;
      path: string;
    } = {
      headers: { authorization: `Bearer ${token}` },
      method: 'GET',
      path: '/protected-sample',
    };
    const context = contextWithAuthHeader(undefined, request);

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(request.user).toMatchObject({ sub: 'user-1', role: 'admin' });
  });

  it('permite continuar sin token cuando la ruta está marcada @Public()', async () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(true);
    const context = contextWithAuthHeader(undefined);
    await expect(guard.canActivate(context)).resolves.toBe(true);
  });

  it('permite continuar sin token cuando la ruta está en ROUTE_RULES como pública', async () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(false);
    const context = contextWithAuthHeader(undefined, {
      headers: {},
      method: 'POST',
      path: '/auth/login',
    });
    await expect(guard.canActivate(context)).resolves.toBe(true);
  });

  // --- T-039: revocación de sesión -------------------------------------------------

  describe('lista de sesiones revocadas', () => {
    const REVOCADO = 'Sesión cerrada: el token fue revocado. Vuelve a iniciar sesión.';
    const INVALIDO = 'Token inválido o expirado.';

    function tokenWithJti(jti: string): string {
      return sign({ sub: 'user-1', role: 'user', jti }, secret, {
        algorithm: 'HS256',
        expiresIn: '15m',
      });
    }

    beforeEach(() => {
      jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(false);
    });

    it('rechaza un token cuyo jti está en la lista de revocados', async () => {
      revokedJtis.add('jti-cerrado');
      const context = contextWithAuthHeader(`Bearer ${tokenWithJti('jti-cerrado')}`);

      await expect(guard.canActivate(context)).rejects.toThrow(UnauthorizedException);
    });

    it('acepta un token cuyo jti NO está en la lista de revocados', async () => {
      revokedJtis.add('otra-sesion');
      const context = contextWithAuthHeader(`Bearer ${tokenWithJti('jti-vigente')}`);

      await expect(guard.canActivate(context)).resolves.toBe(true);
    });

    it('distingue el 401 por revocación del 401 por token inválido', async () => {
      // Es el requisito explícito de la actividad: el cliente tiene que poder saber
      // que su sesión se cerró, no que su token esté corrupto.
      revokedJtis.add('jti-cerrado');
      const revocado = contextWithAuthHeader(`Bearer ${tokenWithJti('jti-cerrado')}`);
      const invalido = contextWithAuthHeader(
        `Bearer ${sign({ sub: 'user-1', role: 'user' }, 'otro-secret')}`,
      );

      await expect(guard.canActivate(revocado)).rejects.toThrow(REVOCADO);
      await expect(guard.canActivate(invalido)).rejects.toThrow(INVALIDO);
    });

    it('revoca solo la sesión indicada: otro token vigente sigue pasando', async () => {
      revokedJtis.add('sesion-de-ana');
      const deBruno = contextWithAuthHeader(`Bearer ${tokenWithJti('sesion-de-bruno')}`);

      await expect(guard.canActivate(deBruno)).resolves.toBe(true);
    });

    it('deja pasar un token sin jti, emitido antes de que el login lo incluyera', async () => {
      const legacy = sign({ sub: 'user-1', role: 'user' }, secret, {
        algorithm: 'HS256',
        expiresIn: '15m',
      });

      await expect(
        guard.canActivate(contextWithAuthHeader(`Bearer ${legacy}`)),
      ).resolves.toBe(true);
    });

    it('confía en el contrato del store: la política de fallo no vive aquí', async () => {
      // El fail-open ante un Redis caído lo implementa RevokedTokenStore.isRevoked, que
      // captura el error y devuelve false (ver revoked-token.store.spec.ts). El guard no
      // lo duplica: tener la decisión en dos sitios haría que cambiarla en uno solo
      // dejara el sistema en un estado incoherente y difícil de razonar.
      const consultas: string[] = [];
      const guardEspia = new JwtAuthGuard(configService, reflector, {
        isRevoked: (jti: string) => {
          consultas.push(jti);
          return Promise.resolve(false);
        },
      } as unknown as RevokedTokenStore);

      await expect(
        guardEspia.canActivate(contextWithAuthHeader(`Bearer ${tokenWithJti('j-1')}`)),
      ).resolves.toBe(true);
      expect(consultas).toEqual(['j-1']);
    });

    it('no consulta la lista cuando la firma del token es inválida', async () => {
      // Un token falsificado no merece un viaje a Redis, y su jti no seria de fiar.
      const isRevoked = jest.fn();
      const guardEspia = new JwtAuthGuard(configService, reflector, {
        isRevoked,
      } as unknown as RevokedTokenStore);
      const context = contextWithAuthHeader(
        `Bearer ${sign({ sub: 'x', role: 'user', jti: 'j' }, 'otro-secret')}`,
      );

      await expect(guardEspia.canActivate(context)).rejects.toThrow(INVALIDO);
      expect(isRevoked).not.toHaveBeenCalled();
    });
  });
});
