// El proxy comodín (T-005) usa un único handler para todas las rutas de un
// prefijo, así que @Public()/@Roles() por-método (T-003/T-004) ya no alcanzan
// para diferenciar rutas dentro de /auth/* o /users/*. Esta tabla reemplaza
// esos decorators como fuente de verdad que consultan JwtAuthGuard y RolesGuard.

export interface RouteRule {
  method: string;
  // Prefijo exacto de path (sin wildcard); coincide con path === prefix o path.startsWith(`${prefix}/`).
  path: string;
  public?: boolean;
  roles?: string[];
}

export const ROUTE_RULES: RouteRule[] = [
  { method: 'GET', path: '/health', public: true },
  { method: 'POST', path: '/auth/login', public: true },
  { method: 'POST', path: '/auth/register', public: true },
  { method: 'PATCH', path: '/users', roles: ['admin'] },
];

function pathMatches(rulePath: string, requestPath: string): boolean {
  return requestPath === rulePath || requestPath.startsWith(`${rulePath}/`);
}

export function findRouteRule(
  method: string,
  path: string,
): RouteRule | undefined {
  return ROUTE_RULES.find(
    (rule) =>
      rule.method === method.toUpperCase() && pathMatches(rule.path, path),
  );
}
