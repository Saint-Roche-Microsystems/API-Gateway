import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import * as http from 'http';
import type { AddressInfo } from 'net';
import request from 'supertest';
import { sign } from 'jsonwebtoken';
import { AppModule } from './../src/app.module';

// Servicio stub mínimo: solo loguea la request recibida y responde un JSON
// identificando qué stub la atendió (para verificar que el prefijo correcto
// llega al destino correcto), tal como pide el "Listo cuando" del issue.
function startStub(
  name: string,
): Promise<{ server: http.Server; port: number }> {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      let body = '';
      req.on('data', (chunk: Buffer) => (body += chunk.toString()));
      req.on('end', () => {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(
          JSON.stringify({
            receivedBy: name,
            method: req.method,
            url: req.url,
            body: body ? (JSON.parse(body) as unknown) : undefined,
            headers: req.headers,
          }),
        );
      });
    });
    server.listen(0, () => {
      const port = (server.address() as AddressInfo).port;
      resolve({ server, port });
    });
  });
}

describe('ProxyController (e2e)', () => {
  let app: INestApplication;
  let stubs: Record<string, http.Server>;
  const token = sign({ sub: 'user-1', role: 'admin' }, 'test-secret', {
    algorithm: 'HS256',
    expiresIn: '15m',
  });

  beforeAll(async () => {
    process.env.JWT_SECRET = 'test-secret';
    process.env.JWT_ALGORITHM = 'HS256';

    const auth = await startStub('auth-service');
    const users = await startStub('users-service');
    const bets = await startStub('bets-service');
    const progression = await startStub('progression-service');

    process.env.AUTH_SERVICE_URL = `http://localhost:${auth.port}`;
    process.env.USERS_SERVICE_URL = `http://localhost:${users.port}`;
    process.env.BETS_SERVICE_URL = `http://localhost:${bets.port}`;
    process.env.PROGRESSION_SERVICE_URL = `http://localhost:${progression.port}`;

    stubs = {
      auth: auth.server,
      users: users.server,
      bets: bets.server,
      progression: progression.server,
    };

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
    await Promise.all(
      Object.values(stubs).map(
        (server) => new Promise((resolve) => server.close(resolve)),
      ),
    );
  });

  it('POST /auth/login llega a auth-service (ruta pública)', async () => {
    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ username: 'demo' })
      .expect(200);
    expect(res.body).toMatchObject({
      receivedBy: 'auth-service',
      method: 'POST',
    });
  });

  it('GET /users llega a users-service', async () => {
    const res = await request(app.getHttpServer())
      .get('/users')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(res.body).toMatchObject({
      receivedBy: 'users-service',
      method: 'GET',
    });
  });

  it('GET /bets llega a bets-service', async () => {
    const res = await request(app.getHttpServer())
      .get('/bets')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(res.body).toMatchObject({
      receivedBy: 'bets-service',
      method: 'GET',
    });
  });

  it('GET /statistics llega a progression-service', async () => {
    const res = await request(app.getHttpServer())
      .get('/statistics')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(res.body).toMatchObject({ receivedBy: 'progression-service' });
  });

  it('GET /ranking llega a progression-service', async () => {
    const res = await request(app.getHttpServer())
      .get('/ranking')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(res.body).toMatchObject({ receivedBy: 'progression-service' });
  });

  it('GET /ranks llega a progression-service', async () => {
    const res = await request(app.getHttpServer())
      .get('/ranks')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(res.body).toMatchObject({ receivedBy: 'progression-service' });
  });

  it('GET /achievements llega a progression-service', async () => {
    const res = await request(app.getHttpServer())
      .get('/achievements')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(res.body).toMatchObject({ receivedBy: 'progression-service' });
  });

  it('PATCH /users/:id con rol admin llega a users-service', async () => {
    const res = await request(app.getHttpServer())
      .patch('/users/42')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(res.body).toMatchObject({
      receivedBy: 'users-service',
      url: '/users/42',
    });
  });

  it('ruta con prefijo desconocido responde 404', () => {
    return request(app.getHttpServer())
      .get('/unknown')
      .set('Authorization', `Bearer ${token}`)
      .expect(404);
  });

  it('T-006: el stub recibe X-User-Id, X-User-Role y X-Request-Id', async () => {
    const res = await request(app.getHttpServer())
      .get('/users')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    const received = res.body as { headers: Record<string, string> };
    expect(received.headers['x-user-id']).toBe('user-1');
    expect(received.headers['x-user-role']).toBe('admin');
    expect(received.headers['x-request-id']).toBeDefined();
  });

  it('T-006: X-Request-Id del cliente se propaga estable al stub y vuelve al cliente', async () => {
    const traceId = 'trace-e2e-12345';
    const res = await request(app.getHttpServer())
      .get('/users')
      .set('Authorization', `Bearer ${token}`)
      .set('X-Request-Id', traceId)
      .expect(200)
      .expect('x-request-id', traceId);
    const received = res.body as { headers: Record<string, string> };
    expect(received.headers['x-request-id']).toBe(traceId);
  });
});
