import { BadGatewayException, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpService } from '@nestjs/axios';
import { AxiosError } from 'axios';
import { of, throwError } from 'rxjs';
import { ProxyController } from './proxy.controller';

describe('ProxyController', () => {
  function buildController(baseUrl: string | undefined, requestFn: jest.Mock) {
    const httpService = { request: requestFn } as unknown as HttpService;
    const configService = {
      get: (key: string) => (key === 'AUTH_SERVICE_URL' ? baseUrl : undefined),
    } as ConfigService;
    return new ProxyController(httpService, configService);
  }

  function mockReqRes(overrides: Partial<Record<string, unknown>> = {}) {
    const req = {
      path: '/auth/login',
      originalUrl: '/auth/login',
      method: 'POST',
      // El middleware `raw` de main.ts deja el cuerpo como Buffer, sea cual sea su tipo.
      body: Buffer.from(JSON.stringify({ username: 'a' })),
      headers: { host: 'localhost', authorization: 'Bearer x' },
      ...overrides,
    };
    const res = {
      status: jest.fn().mockReturnThis(),
      set: jest.fn().mockReturnThis(),
      send: jest.fn().mockReturnThis(),
    };
    return { req, res };
  }

  it('lanza NotFoundException cuando el prefijo no está en el mapa', async () => {
    const controller = buildController('http://x', jest.fn());
    const { req, res } = mockReqRes({
      path: '/unknown',
      originalUrl: '/unknown',
    });

    await expect(controller.proxy(req as never, res as never)).rejects.toThrow(
      NotFoundException,
    );
  });

  it('lanza BadGatewayException cuando la env var del servicio no está configurada', async () => {
    const controller = buildController(undefined, jest.fn());
    const { req, res } = mockReqRes();

    await expect(controller.proxy(req as never, res as never)).rejects.toThrow(
      BadGatewayException,
    );
  });

  interface CapturedRequest {
    method: string;
    url: string;
    data: unknown;
    headers: Record<string, unknown>;
    responseType?: string;
  }

  it('reenvía método, body y headers (sin hop-by-hop) al servicio destino', async () => {
    const requestFn = jest.fn((config: CapturedRequest) => {
      void config;
      return of({ status: 200, headers: {}, data: { ok: true } });
    });
    const controller = buildController('http://auth-service:4001', requestFn);
    const { req, res } = mockReqRes();

    await controller.proxy(req as never, res as never);

    const [calledWith] = requestFn.mock.calls[0];
    expect(calledWith.method).toBe('POST');
    expect(calledWith.url).toBe('http://auth-service:4001/auth/login');
    expect(calledWith.data).toEqual(Buffer.from(JSON.stringify({ username: 'a' })));
    expect(calledWith.headers.authorization).toBe('Bearer x');
    expect(calledWith.headers.host).toBeUndefined();
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.send).toHaveBeenCalledWith({ ok: true });
  });

  it('reenvía el multipart intacto, sin reinterpretarlo', async () => {
    // Es lo que hace funcionar POST /bets/import: el cuerpo lleva el boundary del
    // content-type y cualquier manipulación lo invalida. Antes se enviaba `{}` y el
    // microservicio respondía 422 "file: Field required".
    const multipart = Buffer.from(
      '------b\r\nContent-Disposition: form-data; name="file"; ' +
        'filename="apuestas.xlsx"\r\n\r\nPK\x03\x04\r\n------b--\r\n',
      'binary',
    );
    const requestFn = jest.fn((config: CapturedRequest) => {
      void config;
      return of({ status: 200, headers: {}, data: { imported: 2 } });
    });
    const controller = buildController('http://auth-service:4001', requestFn);
    const { req, res } = mockReqRes({
      body: multipart,
      headers: {
        host: 'localhost',
        'content-type': 'multipart/form-data; boundary=----b',
      },
    });

    await controller.proxy(req as never, res as never);

    const [calledWith] = requestFn.mock.calls[0];
    expect(calledWith.data).toBe(multipart);
    expect(calledWith.headers['content-type']).toBe(
      'multipart/form-data; boundary=----b',
    );
  });

  it('no envía cuerpo cuando la petición no lo trae', async () => {
    const requestFn = jest.fn((config: CapturedRequest) => {
      void config;
      return of({ status: 200, headers: {}, data: { ok: true } });
    });
    const controller = buildController('http://auth-service:4001', requestFn);
    const { req, res } = mockReqRes({
      method: 'GET',
      body: Buffer.alloc(0),
    });

    await controller.proxy(req as never, res as never);

    const [calledWith] = requestFn.mock.calls[0];
    expect(calledWith.data).toBeUndefined();
  });

  it('pide el cuerpo como binario para no corromper las descargas', async () => {
    // Sin responseType, axios decodifica la respuesta como texto UTF-8 y un .xlsx
    // (GET /bets/export, GET /bets/template) llega al cliente como un zip inválido.
    const requestFn = jest.fn((config: CapturedRequest) => {
      void config;
      return of({ status: 200, headers: {}, data: Buffer.from([0x50, 0x4b, 0x03]) });
    });
    const controller = buildController('http://bets-service:8002', requestFn);
    const { req, res } = mockReqRes();

    await controller.proxy(req as never, res as never);

    const [calledWith] = requestFn.mock.calls[0];
    expect(calledWith.responseType).toBe('arraybuffer');
  });

  it('lanza BadGatewayException cuando el servicio destino no responde', async () => {
    const requestFn = jest
      .fn()
      .mockReturnValue(
        throwError(() => new AxiosError('connect ECONNREFUSED')),
      );
    const controller = buildController('http://auth-service:4001', requestFn);
    const { req, res } = mockReqRes();

    await expect(controller.proxy(req as never, res as never)).rejects.toThrow(
      BadGatewayException,
    );
  });

  it('T-006: adjunta X-User-Id/X-User-Role de request.user y genera X-Request-Id si no viene', async () => {
    const requestFn = jest.fn((config: CapturedRequest) => {
      void config;
      return of({ status: 200, headers: {}, data: { ok: true } });
    });
    const controller = buildController('http://auth-service:4001', requestFn);
    const { req, res } = mockReqRes({
      user: { sub: 'user-42', role: 'admin' },
    });

    await controller.proxy(req as never, res as never);

    const [calledWith] = requestFn.mock.calls[0];
    expect(calledWith.headers['x-user-id']).toBe('user-42');
    expect(calledWith.headers['x-user-role']).toBe('admin');
    // UUID v4 generado (formato 8-4-4-4-12).
    expect(calledWith.headers['x-request-id']).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );
  });

  it('T-006: conserva el X-Request-Id que trae el cliente (trazabilidad estable)', async () => {
    const requestFn = jest.fn((config: CapturedRequest) => {
      void config;
      return of({ status: 200, headers: {}, data: { ok: true } });
    });
    const controller = buildController('http://auth-service:4001', requestFn);
    const { req, res } = mockReqRes({
      headers: {
        host: 'localhost',
        authorization: 'Bearer x',
        'x-request-id': 'trace-abc-123',
      },
    });

    await controller.proxy(req as never, res as never);

    const [calledWith] = requestFn.mock.calls[0];
    expect(calledWith.headers['x-request-id']).toBe('trace-abc-123');
    // Y se devuelve el mismo id al cliente.
    expect(res.set).toHaveBeenCalledWith(
      expect.objectContaining({ 'x-request-id': 'trace-abc-123' }),
    );
  });
});
