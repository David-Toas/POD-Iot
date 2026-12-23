import 'reflect-metadata';
import { Controller, Get, Injectable, Module } from '@nestjs/common';
import { APP_GUARD, NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { JwtModule } from '@nestjs/jwt';
import { ScheduleModule } from '@nestjs/schedule';
import { SkipThrottle, ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import helmet from 'helmet';
import { LoggerModule } from 'nestjs-pino';
import { AlertsController } from './alerts/alerts.controller';
import { AlertsService } from './alerts/alerts.service';
import { AuthController } from './auth/auth.controller';
import { AdminGuard, DeviceGuard, UserGuard } from './auth/guards';
import { Db } from './common/db';
import { DbModule } from './common/db.module';
import { ErrorFilter } from './common/errors';
import { config } from './config';
import { DashboardController } from './dashboard/dashboard.controller';
import { DevicesController } from './devices/devices.controller';
import { DevicesRepo } from './devices/devices.repo';
import { DevicesService } from './devices/devices.service';
import { TelemetryController } from './telemetry/telemetry.controller';
import { TelemetryRepo } from './telemetry/telemetry.repo';
import { TelemetryService } from './telemetry/telemetry.service';

/** Rate limit per client IP, and per device on device routes. */
@Injectable()
class ClientThrottlerGuard extends ThrottlerGuard {
  protected async getTracker(req: Record<string, any>) {
    return `${req.ip}:${req.params?.deviceId ?? ''}`;
  }
}

@Controller('health')
@SkipThrottle()
class HealthController {
  constructor(private readonly db: Db) {}
  @Get() async check() { await this.db.query('SELECT 1'); return { status: 'ok' }; }
}

@Module({
  imports: [
    DbModule,
    JwtModule.register({ secret: config.JWT_SECRET, signOptions: { expiresIn: '15m', algorithm: 'HS256' } }),
    ScheduleModule.forRoot(),
    ThrottlerModule.forRoot([{ limit: 300, ttl: 60_000 }]),
    LoggerModule.forRoot({
      pinoHttp: {
        level: process.env.LOG_LEVEL ?? 'info',
        // Only method, path and status: no headers, query strings or bodies.
        serializers: {
          req: (r) => ({ id: r.id, method: r.method, path: r.url.split('?')[0] }),
          res: (r) => ({ statusCode: r.statusCode }),
        },
      },
    }),
  ],
  controllers: [AuthController, DevicesController, TelemetryController, AlertsController, DashboardController, HealthController],
  providers: [
    { provide: APP_GUARD, useClass: ClientThrottlerGuard },
    UserGuard, AdminGuard, DeviceGuard,
    DevicesRepo, DevicesService, TelemetryRepo, TelemetryService, AlertsService,
  ],
})
export class AppModule {}

export async function createApp() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bufferLogs: true });
  app.useBodyParser('json', { limit: '256kb' });
  app.use(helmet());
  app.setGlobalPrefix('api/v1');
  app.useGlobalFilters(new ErrorFilter());
  app.enableShutdownHooks();
  return app;
}
