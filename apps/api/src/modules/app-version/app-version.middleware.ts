import { Injectable, type NestMiddleware } from '@nestjs/common';
import { APP_PLATFORMS, APP_VERSION_HEADERS, type AppPlatform, readAppBuild, uncheckedPhoneBuild, UPGRADE_REQUIRED } from '@mqr/shared';
import type { NextFunction, Request, Response } from 'express';
import { AppVersionService } from './app-version.service.js';

/** HTTP 426 Upgrade Required (Nest's HttpStatus has no name for it). */
const STATUS = 426;

/**
 * Routes an old build must still reach: the policy (to show its update screen) and the health check.
 * Any letter case, as Express routes them (a Wassal review fix).
 */
const ALWAYS = /^\/v1\/(app\/version-policy|health)(\/|\?|$)/i;

/**
 * In both languages: the builds from before the check show the server's message as it comes, and
 * know nothing of the language setting.
 */
const MESSAGE = 'حدّث التطبيق من المتجر عشان تكمل. Update the app from the store to continue.';

/** Whether this call comes from a build the API no longer serves. */
function refused(req: Request, policy: ReturnType<AppVersionService['policy']>): boolean {
  const platform = req.header(APP_VERSION_HEADERS.platform) as AppPlatform | undefined;
  // A phone build from before the check sends neither header: refused (2026-12-01), so it updates.
  if (!platform) return uncheckedPhoneBuild(req.header('user-agent')) !== null;
  const build = readAppBuild(req.header(APP_VERSION_HEADERS.build));
  if (build === null || !APP_PLATFORMS.includes(platform)) return false;
  return build < policy[platform].minBuild;
}

/**
 * Answers a call from a build below its platform's lowest working build with 426 UPGRADE_REQUIRED,
 * before any sign-in check, so an old app shows its update screen whatever it asks. Calls that are
 * not from a phone build (the dashboard, a browser, scripts) pass.
 */
@Injectable()
export class AppVersionMiddleware implements NestMiddleware {
  constructor(private readonly versions: AppVersionService) {}

  use(req: Request, res: Response, next: NextFunction): void {
    if (ALWAYS.test(req.originalUrl) || !refused(req, this.versions.policy())) {
      next();
      return;
    }
    res.status(STATUS).json({ statusCode: STATUS, code: UPGRADE_REQUIRED, message: MESSAGE, error: 'Upgrade Required' });
  }
}
