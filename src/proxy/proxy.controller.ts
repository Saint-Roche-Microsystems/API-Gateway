import {
  All,
  BadGatewayException,
  Controller,
  NotFoundException,
  Req,
  Res,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpService } from '@nestjs/axios';
import type { Request, Response } from 'express';
import { AxiosError } from 'axios';
import { randomUUID } from 'crypto';
import { firstValueFrom } from 'rxjs';
import { SERVICE_MAP } from './service-map';

const HOP_BY_HOP_HEADERS = new Set([
  'host',
  'connection',
  'content-length',
  'transfer-encoding',
]);

@Controller()
export class ProxyController {
  constructor(
    private readonly httpService: HttpService,
    private readonly configService: ConfigService,
  ) {}

  @All('*path')
  async proxy(@Req() req: Request, @Res() res: Response): Promise<void> {
    const prefix = req.path.split('/')[1];
    const envVar = SERVICE_MAP[prefix];

    if (!envVar) {
      throw new NotFoundException(`Ruta no reconocida: ${req.path}`);
    }

    const baseUrl = this.configService.get<string>(envVar);
    if (!baseUrl) {
      throw new BadGatewayException(
        `Servicio destino no configurado (${envVar}).`,
      );
    }

    const headers = { ...req.headers };
    for (const header of HOP_BY_HOP_HEADERS) {
      delete headers[header];
    }

    // T-006: headers de contexto que los microservicios internos consumen sin
    // re-validar el JWT. X-Request-Id se conserva si el cliente ya lo trae
    // (trazabilidad estable en toda la cadena) o se genera uno nuevo.
    const requestId = this.resolveRequestId(req);
    headers['x-request-id'] = requestId;
    if (req.user) {
      headers['x-user-id'] = req.user.sub;
      headers['x-user-role'] = req.user.role;
    }
    // Secreto de servicio a servicio: bets-service (todas sus rutas) y las rutas
    // /internal/* de auth-service/users-service lo exigen. Sin esto, cualquier request
    // que pase por el gateway hacia esos servicios responde 401 aunque el JWT sea válido.
    const internalKey = this.configService.get<string>('INTERNAL_API_KEY');
    if (internalKey) {
      headers['x-internal-key'] = internalKey;
    }

    try {
      const response = await firstValueFrom(
        this.httpService.request({
          method: req.method,
          url: `${baseUrl}${req.originalUrl}`,
          data: req.body as unknown,
          headers,
          validateStatus: () => true,
        }),
      );

      const responseHeaders: Record<string, string> = {
        ...(response.headers as Record<string, string>),
      };
      for (const header of HOP_BY_HOP_HEADERS) {
        delete responseHeaders[header];
      }
      // Devolver el mismo request id al cliente cierra la trazabilidad end-to-end.
      responseHeaders['x-request-id'] = requestId;
      res.status(response.status).set(responseHeaders).send(response.data);
    } catch (error) {
      if (error instanceof AxiosError) {
        throw new BadGatewayException(
          `No se pudo contactar al servicio destino: ${error.message}`,
        );
      }
      throw error;
    }
  }

  private resolveRequestId(req: Request): string {
    const incoming = req.headers['x-request-id'];
    if (typeof incoming === 'string' && incoming.trim() !== '') {
      return incoming;
    }
    if (Array.isArray(incoming) && incoming.length > 0) {
      return incoming[0];
    }
    return randomUUID();
  }
}
