import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { sign } from 'jsonwebtoken';
import { AppModule } from './../src/app.module';

describe('RolesGuard (e2e)', () => {
  let app: INestApplication;

  function tokenFor(role: string): string {
    return sign({ sub: 'user-1', role }, 'test-secret', {
      algorithm: 'HS256',
      expiresIn: '15m',
    });
  }

  beforeEach(async () => {
    process.env.JWT_SECRET = 'test-secret';
    process.env.JWT_ALGORITHM = 'HS256';
    // Sin backend real configurado: verificamos solo que RolesGuard deje pasar
    // (no 403), no el resultado del proxy en sí (eso lo cubre proxy.e2e-spec.ts).
    delete process.env.USERS_SERVICE_URL;

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('PATCH /users/:id sin token responde 401 (JwtAuthGuard corre primero)', () => {
    return request(app.getHttpServer()).patch('/users/1').expect(401);
  });

  it('PATCH /users/:id con rol distinto de admin responde 403', () => {
    return request(app.getHttpServer())
      .patch('/users/1')
      .set('Authorization', `Bearer ${tokenFor('user')}`)
      .expect(403);
  });

  it('PATCH /users/:id con rol admin pasa al handler (RolesGuard deja pasar)', () => {
    return request(app.getHttpServer())
      .patch('/users/1')
      .set('Authorization', `Bearer ${tokenFor('admin')}`)
      .then((res) => expect(res.status).not.toBe(403));
  });
});
