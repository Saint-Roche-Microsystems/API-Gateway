import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RolesGuard } from './roles.guard';
import type { JwtUserPayload } from './jwt-auth.guard';

describe('RolesGuard', () => {
  let guard: RolesGuard;
  let reflector: Reflector;

  function contextWithUser(
    user?: JwtUserPayload,
    method = 'GET',
    path = '/protected-sample',
  ): ExecutionContext {
    const request = { user, method, path };
    return {
      switchToHttp: () => ({
        getRequest: () => request,
      }),
      getHandler: () => ({}),
      getClass: () => ({}),
    } as unknown as ExecutionContext;
  }

  beforeEach(() => {
    reflector = new Reflector();
    guard = new RolesGuard(reflector);
  });

  it('permite continuar cuando la ruta no exige ningún rol', () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(undefined);
    const context = contextWithUser({ sub: 'user-1', role: 'user' });
    expect(guard.canActivate(context)).toBe(true);
  });

  it('rechaza con 403 cuando el usuario no tiene el rol requerido', () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(['admin']);
    const context = contextWithUser({ sub: 'user-1', role: 'user' });
    expect(() => guard.canActivate(context)).toThrow(ForbiddenException);
  });

  it('rechaza con 403 cuando no hay usuario en la request', () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(['admin']);
    const context = contextWithUser(undefined);
    expect(() => guard.canActivate(context)).toThrow(ForbiddenException);
  });

  it('permite continuar cuando el usuario tiene el rol requerido', () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(['admin']);
    const context = contextWithUser({ sub: 'admin-1', role: 'admin' });
    expect(guard.canActivate(context)).toBe(true);
  });

  it('usa ROUTE_RULES cuando no hay metadata @Roles() (ej. proxy comodín)', () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(undefined);
    const context = contextWithUser(
      { sub: 'user-1', role: 'user' },
      'PATCH',
      '/users/42',
    );
    expect(() => guard.canActivate(context)).toThrow(ForbiddenException);
  });
});
