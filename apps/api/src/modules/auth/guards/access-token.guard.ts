import { type CanActivate, type ExecutionContext, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { APP_PLATFORMS, APP_SEEN_EVERY_MS, APP_VERSION_HEADERS, type AppPlatform, readAppBuild } from '@mqr/shared';
import type { Request } from 'express';
import type { AuthUser } from '../../../common/decorators/current-user.decorator.js';
import { IS_PUBLIC } from '../../../common/decorators/public.decorator.js';
import { UsersRepository } from '../../users/users.repository.js';
import type { UserRow } from '../../users/users.schema.js';
import { TokenUsers } from '../token-users.js';

/**
 * Global guard: every route needs a valid access token unless it is @Public().
 * The account is re-read, so a deleted account loses access at once.
 * A public route still reads a valid token, so it can tailor the answer (best match);
 * a missing or bad one there just means a guest.
 */
@Injectable()
export class AccessTokenGuard implements CanActivate {
  private readonly log = new Logger(AccessTokenGuard.name);

  constructor(
    private readonly reflector: Reflector,
    private readonly tokens: TokenUsers,
    private readonly users: UsersRepository,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    // The chat socket signs in once, when it connects (ChatGateway); its events have no HTTP request.
    if (ctx.getType() !== 'http') return true;
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [ctx.getHandler(), ctx.getClass()]);
    const req = ctx.switchToHttp().getRequest<Request & { user?: AuthUser }>();
    const user = await this.userOf(req);
    if (user) req.user = user;
    if (isPublic || user) return true;
    throw new UnauthorizedException();
  }

  private async userOf(req: Request): Promise<AuthUser | undefined> {
    const [scheme, token] = req.headers.authorization?.split(' ') ?? [];
    const row = await this.tokens.accountOf(scheme === 'Bearer' ? token : undefined);
    if (!row) return undefined;
    await this.noteApp(req, row);
    return { id: row.id, role: row.role };
  }

  /**
   * Keeps the account's app build for the app versions report: when it changed, or when the same
   * one was last written 6 hours ago or more. A failed write never fails the call.
   */
  private async noteApp(req: Request, row: UserRow): Promise<void> {
    const build = readAppBuild(req.header(APP_VERSION_HEADERS.build));
    const platform = req.header(APP_VERSION_HEADERS.platform) as AppPlatform | undefined;
    if (build === null || !platform || !APP_PLATFORMS.includes(platform)) return;
    const fresh = row.appBuild === build && row.appPlatform === platform && row.appSeenAt !== null && Date.now() - row.appSeenAt.getTime() < APP_SEEN_EVERY_MS;
    if (fresh) return;
    await this.users.recordApp(row.id, build, platform).catch((e: unknown) => this.log.warn(`app build not kept for user ${row.id}: ${String(e)}`));
  }
}
