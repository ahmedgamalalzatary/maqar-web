import { Controller, Get, Injectable } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { APP_ACTIVE_DAYS, APP_USER_ROLES, type AppBuildCount, type AppPlatform, type AppUserRole, type AppVersionsReport, appVersionRows } from '@mqr/shared';
import { and, count, gte, inArray, isNotNull, isNull } from 'drizzle-orm';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { type Db, InjectDb } from '../../core/db/db.module.js';
import { users } from '../users/users.schema.js';
import { AppVersionService } from './app-version.service.js';

/** The app versions report: the accounts seen in the last 30 days, per platform, build and role. */
@Injectable()
export class AppVersionsReportService {
  constructor(
    @InjectDb() private readonly db: Db,
    private readonly versions: AppVersionService,
  ) {}

  async report(): Promise<AppVersionsReport> {
    const since = new Date(Date.now() - APP_ACTIVE_DAYS * 24 * 60 * 60 * 1000);
    const counted = await this.db
      .select({ platform: users.appPlatform, build: users.appBuild, role: users.role, users: count() })
      .from(users)
      .where(and(inArray(users.role, [...APP_USER_ROLES]), isNull(users.deletedAt), isNotNull(users.appBuild), isNotNull(users.appPlatform), gte(users.appSeenAt, since)))
      .groupBy(users.appPlatform, users.appBuild, users.role);
    const counts: AppBuildCount[] = counted.map((c) => ({ platform: c.platform as AppPlatform, build: c.build!, role: c.role as AppUserRole, users: c.users }));
    const policy = this.versions.policy();
    return { days: APP_ACTIVE_DAYS, policy, rows: appVersionRows(counts, policy) };
  }
}

/** Router for `/v1/admin/app-versions`: who is on which app build, against the version policy. */
@ApiTags('admin')
@ApiBearerAuth()
@Roles('admin')
@Controller('admin/app-versions')
export class AdminAppVersionsReportController {
  constructor(private readonly reports: AppVersionsReportService) {}

  @Get()
  @ApiOkResponse({ description: 'The accounts seen in the last 30 days per platform, build and role, against the version policy' })
  report(): Promise<AppVersionsReport> {
    return this.reports.report();
  }
}
