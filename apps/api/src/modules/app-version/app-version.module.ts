import { type MiddlewareConsumer, Module, type NestModule } from '@nestjs/common';
import { AppVersionController } from './app-version.controller.js';
import { AppVersionMiddleware } from './app-version.middleware.js';
import { AppVersionService } from './app-version.service.js';
import { AdminAppVersionsReportController, AppVersionsReportService } from './app-versions-report.js';

/** The app version check: the policy from the code, the check on every call, and who is on which build. */
@Module({ controllers: [AppVersionController, AdminAppVersionsReportController], providers: [AppVersionService, AppVersionMiddleware, AppVersionsReportService] })
export class AppVersionModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(AppVersionMiddleware).forRoutes('*');
  }
}
