import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import * as http from 'http';
import type { AddressInfo } from 'net';
import request from 'supertest';
import { sign } from 'jsonwebtoken';
import { AppModule } from './../src/app.module';

// T-008: valida la cadena JwtAuthGuard + @Public()/ROUTE_RULES + RolesGuard.
// Determinística: el "servicio destino" es un stub HTTP in-process levantado
// por el propio test, no un servicio externo real.
function startStub(): Promise<{ server: http.Server; port: number }> {
  return new Promise((resolve) => {
    const server = http.createServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ proxied: true }));
    });
    server.listen(0, () => {
      const port = (server.address() as AddressInfo).port;
      resolve({ server, port });
    });
  });
}

describe('Cadena de guards (e2e)', () => {
  let app: INestApplication;
  let stub: http.Server;

  function tokenFor(role: string): string {
    return sign({ sub: 'user-1', role }, 'test-secret', {
      algorithm: 'HS256',
      expiresIn: '15m',
    });
  }

  beforeAll(async () => {
    process.env.JWT_SECRET = 'test-secret';
    process.env.JWT_ALGORITHM = 'HS256';

    const usersStub = await startStub();
    stub = usersStub.server;
    process.env.USERS_SERVICE_URL = `http://localhost:${usersStub.port}`;

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
    await new Promise((resolve) => stub.close(resolve));
  });

  // Caso 1: ruta pública sin token → 200.
  it('ruta pública (/health) sin token → 200', () => {
    return request(app.getHttpServer()).get('/health').expect(200);
  });

  // Caso 2: ruta protegida sin token → 401.
  it('ruta protegida (/users) sin token → 401', () => {
    return request(app.getHttpServer()).get('/users').expect(401);
  });

  // Caso 3: token válido pero rol insuficiente en ruta admin → 403.
  it('ruta admin (PATCH /users/:id) con rol insuficiente → 403', () => {
    return request(app.getHttpServer())
      .patch('/users/1')
      .set('Authorization', `Bearer ${tokenFor('user')}`)
      .expect(403);
  });

  // Caso 4: token válido y rol correcto → 200 y request proxied.
  it('ruta admin (PATCH /users/:id) con rol admin → 200 y request proxied', async () => {
    const res = await request(app.getHttpServer())
      .patch('/users/1')
      .set('Authorization', `Bearer ${tokenFor('admin')}`)
      .expect(200);
    expect(res.body).toMatchObject({ proxied: true });
  });
});
