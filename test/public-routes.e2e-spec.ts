import { Test, TestingModule } from '@nestjs/testing';
import { Controller, Get, INestApplication } from '@nestjs/common';
import request from 'supertest';
import { AppModule } from './../src/app.module';

// Controller solo para este test: una ruta SIN @Public() para comprobar que
// el guard global sigue exigiendo token en cualquier ruta no exenta.
@Controller('protected-sample')
class ProtectedSampleController {
  @Get()
  ping() {
    return { status: 'ok' };
  }
}

describe('Rutas públicas vs protegidas (e2e)', () => {
  let app: INestApplication;

  beforeEach(async () => {
    process.env.JWT_SECRET = 'test-secret';
    process.env.JWT_ALGORITHM = 'HS256';
    // Sin backend real configurado: verificamos solo que el guard deje pasar
    // (no 401), no el resultado del proxy en sí (eso lo cubre proxy.e2e-spec.ts).
    delete process.env.AUTH_SERVICE_URL;

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
      controllers: [ProtectedSampleController],
    }).compile();

    app = moduleFixture.createNestApplication();
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('GET /health responde sin token (pública)', () => {
    return request(app.getHttpServer()).get('/health').expect(200);
  });

  it('POST /auth/login no exige token (pública): el guard deja pasar', () => {
    return request(app.getHttpServer())
      .post('/auth/login')
      .then((res) => expect(res.status).not.toBe(401));
  });

  it('POST /auth/register no exige token (pública): el guard deja pasar', () => {
    return request(app.getHttpServer())
      .post('/auth/register')
      .then((res) => expect(res.status).not.toBe(401));
  });

  it('cualquier otra ruta sin @Public() sigue exigiendo token (401)', () => {
    return request(app.getHttpServer()).get('/protected-sample').expect(401);
  });
});
