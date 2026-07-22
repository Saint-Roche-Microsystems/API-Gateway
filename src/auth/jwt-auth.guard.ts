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

export interface JwtUserPayload {
  sub: string;
  role: string;
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly configService: ConfigService,
    private readonly reflector: Reflector,
  ) {}

  canActivate(context: ExecutionContext): boolean {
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

    try {
      const payload = verify(token, secret as string, {
        algorithms: [algorithm as 'HS256'],
      }) as JwtUserPayload;
      request.user = payload;
    } catch {
      throw new UnauthorizedException('Token inválido o expirado.');
    }

    return true;
  }

  private extractTokenFromHeader(request: Request): string | undefined {
    const authHeader = request.headers.authorization;
    if (!authHeader) return undefined;

    const [type, token] = authHeader.split(' ');
    return type === 'Bearer' ? token : undefined;
  }
}
