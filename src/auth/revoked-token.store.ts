import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as Sentry from '@sentry/node';
import Redis from 'ioredis';

// T-039: lado de *lectura* de la lista de sesiones revocadas. Quien escribe es
// auth-service en POST /auth/logout; aquí solo se consulta.
//
// El prefijo de la clave es contrato compartido entre ambos servicios
// (REVOKED_TOKENS_KEY_PREFIX en el docker-compose). Si divergen, el logout responde 200
// pero el guard nunca encuentra la clave: el token seguiría entrando y el fallo sería
// silencioso.
const DEFAULT_KEY_PREFIX = 'revoked_jti';

@Injectable()
export class RevokedTokenStore implements OnModuleDestroy {
  private readonly logger = new Logger(RevokedTokenStore.name);
  private readonly client: Redis | null;
  private readonly keyPrefix: string;

  constructor(private readonly configService: ConfigService) {
    this.keyPrefix =
      this.configService.get<string>('REVOKED_TOKENS_KEY_PREFIX') ??
      DEFAULT_KEY_PREFIX;

    const uri = this.configService.get<string>('REDIS_URI');
    if (!uri) {
      // Sin Redis configurado el gateway sigue arrancando y validando firma y
      // expiración como siempre; solo pierde la revocación. Es coherente con el
      // fail-open de más abajo y permite levantar el gateway suelto en desarrollo.
      this.logger.warn(
        'REDIS_URI no configurada: la revocación de sesiones queda deshabilitada.',
      );
      this.client = null;
      return;
    }

    this.client = new Redis(uri, {
      // El guard consulta esto en el camino crítico de CADA petición autenticada.
      // Sin estas dos opciones ioredis encola los comandos y reintenta mientras el
      // servidor está caído, así que "fallar abierto" se convertiría en "colgar la
      // petición hasta el timeout": el comando debe fallar ya para poder decidir.
      enableOfflineQueue: false,
      maxRetriesPerRequest: 1,
      connectTimeout: 1000,
    });

    // ioredis emite 'error' de forma asíncrona; sin listener, un Redis caído tumbaría
    // el proceso entero con un unhandled error event.
    this.client.on('error', (error: Error) => {
      this.logger.warn(`Redis inaccesible: ${error.message}`);
    });
  }

  /**
   * ¿La sesión identificada por este `jti` fue cerrada?
   *
   * **Falla abierto**: si Redis no responde, devuelve `false` y el token pasa siempre
   * que su firma y expiración sean válidas. Es la misma decisión que ya tomó
   * `RedisSecurityEventPublisher` en auth-service (`redis_stream_publisher.py:30`):
   * un Redis caído no debe tumbar el sistema. El riesgo aceptado es que, durante una
   * caída, un token revocado vuelva a ser válido hasta que expire; la alternativa era
   * dejar sin servicio *todo* el tráfico autenticado.
   */
  async isRevoked(jti: string): Promise<boolean> {
    if (!this.client) return false;

    try {
      return (await this.client.exists(`${this.keyPrefix}:${jti}`)) === 1;
    } catch (error) {
      Sentry.withScope((scope) => {
        scope.setTag('service', 'api-gateway');
        scope.setTag('transport', 'redis');
        scope.setTag('failure_mode', 'fail-open');
        Sentry.captureException(error);
      });
      this.logger.error(
        'No se pudo consultar la lista de revocados; se deja pasar el token (fail-open).',
      );
      return false;
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (!this.client) return;

    try {
      // quit() manda un QUIT y espera respuesta: es el cierre limpio.
      await this.client.quit();
    } catch {
      // ...pero si la conexión ya estaba caída no hay por dónde mandarlo, y con
      // enableOfflineQueue:false el comando lanza. Apagar el gateway no puede fallar
      // por no poder despedirse de un Redis que ya no está: se corta y punto.
      this.client.disconnect();
    }
  }
}
