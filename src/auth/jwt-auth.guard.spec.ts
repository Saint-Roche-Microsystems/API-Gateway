import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { sign } from 'jsonwebtoken';
import { JwtAuthGuard } from './jwt-auth.guard';

describe('JwtAuthGuard', () => {
  const secret = 'test-secret';
  let guard: JwtAuthGuard;
  let reflector: Reflector;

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

  beforeEach(() => {
    reflector = new Reflector();
    guard = new JwtAuthGuard(configService, reflector);
  });

  it('rechaza la request cuando no hay header Authorization', () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(false);
    const context = contextWithAuthHeader(undefined);
    expect(() => guard.canActivate(context)).toThrow(UnauthorizedException);
  });

  it('rechaza un token con firma inválida', () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(false);
    const token = sign({ sub: 'user-1', role: 'user' }, 'otro-secret', {
      algorithm: 'HS256',
    });
    const context = contextWithAuthHeader(`Bearer ${token}`);
    expect(() => guard.canActivate(context)).toThrow(UnauthorizedException);
  });

  it('rechaza un token expirado', () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(false);
    const token = sign({ sub: 'user-1', role: 'user' }, secret, {
      algorithm: 'HS256',
      expiresIn: -10,
    });
    const context = contextWithAuthHeader(`Bearer ${token}`);
    expect(() => guard.canActivate(context)).toThrow(UnauthorizedException);
  });

  it('permite continuar y adjunta el payload en request.user cuando el token es válido', () => {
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

    expect(guard.canActivate(context)).toBe(true);
    expect(request.user).toMatchObject({ sub: 'user-1', role: 'admin' });
  });

  it('permite continuar sin token cuando la ruta está marcada @Public()', () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(true);
    const context = contextWithAuthHeader(undefined);
    expect(guard.canActivate(context)).toBe(true);
  });

  it('permite continuar sin token cuando la ruta está en ROUTE_RULES como pública', () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(false);
    const context = contextWithAuthHeader(undefined, {
      headers: {},
      method: 'POST',
      path: '/auth/login',
    });
    expect(guard.canActivate(context)).toBe(true);
  });
});
