import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtAuthGuard } from './jwt-auth.guard';
import { RevokedTokenStore } from './revoked-token.store';
import { RolesGuard } from './roles.guard';

@Module({
  providers: [
    // Lista de sesiones revocadas (T-039), que JwtAuthGuard consulta por inyección.
    RevokedTokenStore,
    // Orden importa: JwtAuthGuard puebla request.user antes de que RolesGuard lo lea.
    {
      provide: APP_GUARD,
      useClass: JwtAuthGuard,
    },
    {
      provide: APP_GUARD,
      useClass: RolesGuard,
    },
  ],
})
export class AuthModule {}
