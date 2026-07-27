import './instrument';

import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { raw } from 'express';
import { AppModule } from './app.module';
import { SentryExceptionFilter } from './common/sentry-exception.filter';

// Tope del cuerpo que el gateway acepta reenviar. Holgado frente al de bets-service
// (2 MiB para los .xlsx de importación), que es quien manda de verdad.
const MAX_BODY_SIZE = '10mb';

async function bootstrap() {
  // El gateway no interpreta los cuerpos, los reenvía. Con el parser de JSON por defecto,
  // un multipart/form-data (la subida de .xlsx a POST /bets/import) no se parsea y llegaba
  // vacío al microservicio; capturándolo crudo, cualquier content-type viaja intacto.
  const app = await NestFactory.create(AppModule, { bodyParser: false });
  app.use(raw({ type: () => true, limit: MAX_BODY_SIZE }));
  app.useGlobalFilters(new SentryExceptionFilter());
  const configService = app.get(ConfigService);

  // Sin esto el navegador bloquea toda llamada del frontend (Vite/Vercel) al gateway:
  // CORS lo resuelve el propio gateway, único borde HTTP público de la plataforma.
  const corsOrigins = (configService.get<string>('CORS_ORIGINS') ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);
  const corsOriginRegex = configService.get<string>('CORS_ORIGIN_REGEX');
  app.enableCors({
    origin: corsOriginRegex
      ? [...corsOrigins, new RegExp(corsOriginRegex)]
      : corsOrigins,
    credentials: true,
  });

  const port = configService.get<string>('PORT') ?? 3000;
  await app.listen(port);
}
void bootstrap();
