import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { HealthModule } from './health/health.module';
import { AuthModule } from './auth/auth.module';
import { UsersModule } from './users/users.module';
import { BetsModule } from './bets/bets.module';
import { StatisticsModule } from './statistics/statistics.module';
import { ProxyModule } from './proxy/proxy.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: `.env.${process.env.NODE_ENV ?? 'development'}`,
    }),
    AuthModule,
    UsersModule,
    BetsModule,
    StatisticsModule,
    // HealthModule antes que ProxyModule: /health debe resolver por su propio
    // controller antes de caer en el catch-all del proxy.
    HealthModule,
    ProxyModule,
  ],
})
export class AppModule {}
