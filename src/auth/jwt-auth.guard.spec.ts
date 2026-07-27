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
});
