import { ConfigService } from '@nestjs/config';
import { RevokedTokenStore } from './revoked-token.store';

// T-039: aquí vive la política de fallo del sistema de revocación. El JwtAuthGuard
// confía en que `isRevoked` nunca lanza, así que es este archivo el que tiene que
// demostrarlo — incluso con Redis caído.
describe('RevokedTokenStore', () => {
  function configWith(values: Record<string, string>): ConfigService {
    return {
      get: (key: string) => values[key],
    } as unknown as ConfigService;
  }

  it('queda deshabilitado y no revoca nada si no hay REDIS_URI', async () => {
    // El gateway debe poder levantarse suelto en desarrollo, sin Redis: pierde la
    // revocación, pero sigue validando firma y expiración como siempre.
    const store = new RevokedTokenStore(configWith({}));

    await expect(store.isRevoked('cualquier-jti')).resolves.toBe(false);

    await store.onModuleDestroy();
  });

  it('falla abierto cuando Redis está inaccesible', async () => {
    // Puerto cerrado a propósito: simula el Redis caído del que habla la pregunta 2 de
    // la bitácora. Decisión consciente: se acepta que un token revocado vuelva a pasar
    // durante la caída, antes que dejar sin servicio todo el tráfico autenticado.
    //
    // Responde rápido gracias a enableOfflineQueue:false y maxRetriesPerRequest:1; sin
    // esas opciones ioredis encolaría el comando y la petición se colgaría en vez de
    // "fallar abierto".
    const store = new RevokedTokenStore(
      configWith({ REDIS_URI: 'redis://127.0.0.1:1' }),
    );

    await expect(store.isRevoked('jti-cualquiera')).resolves.toBe(false);

    await store.onModuleDestroy();
  });
});
