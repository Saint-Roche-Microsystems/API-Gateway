import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import * as http from 'http';
import type { AddressInfo } from 'net';
import request from 'supertest';
import { sign } from 'jsonwebtoken';
import { AppModule } from './../src/app.module';
import { RevokedTokenStore } from './../src/auth/revoked-token.store';

// T-039: el mínimo viable de la actividad, probado extremo a extremo por HTTP.
//
// "Logout responde 200 y la misma ruta protegida, con el mismo token, pasa de 200 a
// 401." Aquí se comprueba la segunda mitad —la que depende del gateway— sin Redis real:
// se sustituye RevokedTokenStore por un doble en memoria, igual que guards-chain
// sustituye el servicio destino por un stub HTTP in-process.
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

describe('Revocación de sesión (e2e)', () => {
  let app: INestApplication;
  let stub: http.Server;
  let revocados: Set<string>;

  function tokenConJti(jti: string, sub = 'user-1'): string {
    return sign({ sub, role: 'user', jti }, 'test-secret', {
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

    revocados = new Set<string>();

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(RevokedTokenStore)
      .useValue({
        isRevoked: (jti: string) => Promise.resolve(revocados.has(jti)),
        onModuleDestroy: () => Promise.resolve(),
      })
      .compile();

    app = moduleFixture.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
    await new Promise((resolve) => stub.close(resolve));
  });

  it('la MISMA petición con el MISMO token pasa de 200 a 401 tras revocarlo', async () => {
    const token = tokenConJti('sesion-abierta');

    // Antes: la ruta protegida responde.
    await request(app.getHttpServer())
      .get('/users')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    // El logout de auth-service escribiría exactamente esto en Redis.
    revocados.add('sesion-abierta');

    // Después: mismo token, misma ruta, mismo método.
    const res = await request(app.getHttpServer())
      .get('/users')
      .set('Authorization', `Bearer ${token}`)
      .expect(401);

    expect(res.body.message).toContain('revocado');
  });

  it('el 401 por revocación se distingue del 401 por token inválido', async () => {
    revocados.add('cerrada');

    const revocado = await request(app.getHttpServer())
      .get('/users')
      .set('Authorization', `Bearer ${tokenConJti('cerrada')}`)
      .expect(401);

    const invalido = await request(app.getHttpServer())
      .get('/users')
      .set('Authorization', `Bearer ${sign({ sub: 'x', role: 'user' }, 'otro-secret')}`)
      .expect(401);

    expect(revocado.body.message).not.toEqual(invalido.body.message);
  });

  it('revocar la sesión de un usuario no afecta al token vigente de otro', async () => {
    revocados.add('sesion-de-ana');

    await request(app.getHttpServer())
      .get('/users')
      .set('Authorization', `Bearer ${tokenConJti('sesion-de-ana', 'ana')}`)
      .expect(401);

    await request(app.getHttpServer())
      .get('/users')
      .set('Authorization', `Bearer ${tokenConJti('sesion-de-bruno', 'bruno')}`)
      .expect(200);
  });
});
