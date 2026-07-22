# api-gateway

API Gateway (NestJS) — único punto de entrada público de la plataforma
`fijazoo-api`. Valida JWT, autoriza por rol y reenvía cada request al
microservicio dueño del dominio correspondiente.

Repo independiente del monolito de referencia (`fijazoo-api`) y del board de
planificación (`Fijazo-Horrrocruxes-SRMC`); su epic es **Gateway** dentro del
plan de migración a microservicios.

## Estructura

```
src/
├── auth/          # JwtAuthGuard, RolesGuard, decoradores @Public()/@Roles(), tabla de rutas
├── health/        # GET /health
├── proxy/         # Enrutamiento por prefijo hacia los microservicios de dominio
├── users/         # Módulo placeholder del dominio Users
├── bets/          # Módulo placeholder del dominio Bets
└── statistics/    # Módulo placeholder del dominio Statistics
```

## Variables de entorno

Copiar `.env.example` como `.env.development` o `.env.production`.

| Variable | Descripción |
|---|---|
| `PORT` | Puerto HTTP del gateway (default `3000`). |
| `JWT_SECRET` / `JWT_ALGORITHM` | Secreto compartido con los microservicios para validar el JWT. |
| `AUTH_SERVICE_URL`, `USERS_SERVICE_URL`, `BETS_SERVICE_URL`, `PROGRESSION_SERVICE_URL` | URL base de cada servicio destino del proxy. |

## Desarrollo local

```bash
npm install
npm run start:dev   # http://localhost:3000/health
```

## Tests

```bash
npm test            # unitarios
npm run test:e2e    # e2e (guards, proxy con stubs, headers de contexto)
```

## Docker

```bash
docker compose up --build api-gateway
```

Levanta el gateway como único servicio con puerto público expuesto (`3000`).
Los microservicios internos no publican puertos al host.
