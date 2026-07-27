import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { verify } from 'jsonwebtoken';
import type { Request } from 'express';
import { IS_PUBLIC_KEY } from './public.decorator';
import { findRouteRule } from './route-rules';
import { RevokedTokenStore } from './revoked-token.store';

export interface JwtUserPayload {
  sub: string;
  role: string;
  // T-039: identificador de sesión. Opcional a propósito: los tokens emitidos antes
  // de que el login lo incluyera siguen siendo legítimos hasta que expiren, así que
  // se dejan pasar aunque no haya forma de revocarlos.
  jti?: string;
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly configService: ConfigService,
    private readonly reflector: Reflector,
    private readonly revokedTokens: RevokedTokenStore,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublicByDecorator = this.reflector.getAllAndOverride<boolean>(
      IS_PUBLIC_KEY,
      [context.getHandler(), context.getClass()],
    );

    const request = context.switchToHttp().getRequest<Request>();
    const rule = findRouteRule(request.method, request.path);
    const isPublicByRule = rule?.public === true;

    if (isPublicByDecorator || isPublicByRule) {
      return true;
    }

    const token = this.extractTokenFromHeader(request);

    if (!token) {
      throw new UnauthorizedException('Token no proporcionado.');
    }

    const secret = this.configService.get<string>('JWT_SECRET');
    const algorithm = this.configService.get<string>('JWT_ALGORITHM');

    let payload: JwtUserPayload;
    try {
      payload = verify(token, secret as string, {
        algorithms: [algorithm as 'HS256'],
      }) as JwtUserPayload;
    } catch {
      throw new UnauthorizedException('Token inválido o expirado.');
    }

    // T-039: la firma es válida, pero la sesión pudo cerrarse antes de que el token
    // expirase. Va después del verify a propósito: un token con firma falsa no merece
    // una consulta a Redis, y su `jti` no sería de fiar.
    //
    // El mensaje es distinto del de arriba porque el caso es distinto y accionable: no
    // hay nada roto en el token, simplemente esa sesión ya se cerró y toca volver a
    // iniciar sesión.
    if (payload.jti && (await this.revokedTokens.isRevoked(payload.jti))) {
      throw new UnauthorizedException(
        'Sesión cerrada: el token fue revocado. Vuelve a iniciar sesión.',
      );
    }

    request.user = payload;
    return true;
  }

  private extractTokenFromHeader(request: Request): string | undefined {
    const authHeader = request.headers.authorization;
    if (!authHeader) return undefined;

    const [type, token] = authHeader.split(' ');
    return type === 'Bearer' ? token : undefined;
  }
}
