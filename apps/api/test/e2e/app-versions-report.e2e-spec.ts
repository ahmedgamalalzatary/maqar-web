import type { INestApplication } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { DB, type Db } from '../../src/core/db/db.module.js';
import { AppVersionService } from '../../src/modules/app-version/app-version.service.js';
import { users } from '../../src/modules/users/users.schema.js';
import { createTestApp } from '../utils/app.js';
import { bearer, signUp } from '../utils/auth.js';
import { resetDb } from '../utils/db.js';

interface Seen {
  app_build: number | null;
  app_platform: string | null;
  /** Seconds since app_seen_at (the API and MySQL both keep UTC). */
  age: number | null;
  updated_at: string;
}

describe('the app versions report (e2e)', () => {
  let app: INestApplication<App>;
  let db: Db;
  const http = () => request(app.getHttpServer());
  const seen = async (id: number) => {
    const [rows] = (await db.execute(
      sql`SELECT app_build, app_platform, TIMESTAMPDIFF(SECOND, app_seen_at, UTC_TIMESTAMP()) AS age, DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at FROM users WHERE id = ${id}`,
    )) as unknown as [Seen[]];
    return rows[0]!;
  };
  /** A new account of that role and its access token. */
  const account = async (role: 'client' | 'agent' | 'admin' = 'client') => {
    const { user, accessToken } = await signUp(app);
    if (role !== 'client') await db.update(users).set({ role }).where(eq(users.id, user.id));
    return { id: user.id, auth: bearer(accessToken) };
  };
  const me = (auth: Record<string, string>, build?: string, platform?: string) => {
    const req = http().get('/v1/me').set(auth);
    if (build !== undefined) req.set('x-app-build', build);
    if (platform !== undefined) req.set('x-app-platform', platform);
    return req.expect(200);
  };

  beforeAll(async () => {
    await resetDb();
    app = await createTestApp();
    db = app.get<Db>(DB);
  });
  afterEach(() => vi.restoreAllMocks());
  afterAll(async () => {
    await app.close();
  });

  it("keeps a signed-in account's last build and platform, at most once every 6 hours for the same build", async () => {
    const { id, auth } = await account();
    await db.execute(sql`UPDATE users SET updated_at = '2026-01-01 00:00:00' WHERE id = ${id}`);

    // The dashboard and a browser send no build: nothing is kept.
    await me(auth);
    expect(await seen(id)).toMatchObject({ app_build: null, app_platform: null, age: null });

    await me(auth, '139', 'android');
    const first = await seen(id);
    expect(first).toMatchObject({ app_build: 139, app_platform: 'android' });
    expect(first.age).toBeLessThan(60);
    // Not a change to the account.
    expect(first.updated_at).toBe('2026-01-01 00:00:00');

    // The same build within 6 hours: not written again.
    await db.execute(sql`UPDATE users SET app_seen_at = UTC_TIMESTAMP() - INTERVAL 5 HOUR WHERE id = ${id}`);
    await me(auth, '139', 'android');
    expect((await seen(id)).age).toBeGreaterThanOrEqual(5 * 3600);

    // 6 hours later it is.
    await db.execute(sql`UPDATE users SET app_seen_at = UTC_TIMESTAMP() - INTERVAL 7 HOUR WHERE id = ${id}`);
    await me(auth, '139', 'android');
    expect((await seen(id)).age).toBeLessThan(60);

    // A new build (the user updated) is kept at once; a bad header is ignored.
    await me(auth, '141', 'android');
    expect(await seen(id)).toMatchObject({ app_build: 141, app_platform: 'android' });
    await me(auth, '150', 'web');
    await me(auth, 'x', 'ios');
    expect(await seen(id)).toMatchObject({ app_build: 141, app_platform: 'android' });
  });

  it('counts the accounts active in the last 30 days per platform, build and role; admins only', async () => {
    await resetDb();
    vi.spyOn(app.get(AppVersionService), 'policy').mockReturnValue({ android: { minBuild: 120, latestBuild: 141 }, ios: { minBuild: 1, latestBuild: 1 } });
    const admin = await account('admin');
    const put = async (role: 'client' | 'agent' | 'admin', build: number, platform: string, daysAgo: number) => {
      const a = await account(role);
      await db.execute(sql`UPDATE users SET app_build = ${build}, app_platform = ${platform}, app_seen_at = UTC_TIMESTAMP() - INTERVAL ${daysAgo} DAY WHERE id = ${a.id}`);
      return a;
    };
    const client = await put('client', 141, 'android', 0);
    await put('client', 141, 'android', 29);
    await put('agent', 141, 'android', 1);
    await put('client', 139, 'android', 3);
    await put('agent', 118, 'android', 2);
    await put('client', 1, 'ios', 0);
    // Not counted: quiet for over 30 days, deleted, or an admin.
    await put('client', 125, 'android', 31);
    const gone = await put('client', 125, 'android', 0);
    await db.update(users).set({ deletedAt: new Date() }).where(eq(users.id, gone.id));
    await put('admin', 125, 'android', 0);

    const res = await http().get('/v1/admin/app-versions').set(admin.auth).expect(200);
    expect(res.body).toEqual({
      days: 30,
      policy: { android: { minBuild: 120, latestBuild: 141 }, ios: { minBuild: 1, latestBuild: 1 } },
      rows: [
        { platform: 'android', build: 141, status: 'ok', clients: 2, agents: 1, users: 3, older: 2 },
        { platform: 'android', build: 139, status: 'update', clients: 1, agents: 0, users: 1, older: 1 },
        { platform: 'android', build: 118, status: 'blocked', clients: 0, agents: 1, users: 1, older: 0 },
        { platform: 'ios', build: 1, status: 'ok', clients: 1, agents: 0, users: 1, older: 0 },
      ],
    });

    await http().get('/v1/admin/app-versions').set(client.auth).expect(403);
    await http().get('/v1/admin/app-versions').expect(401);
  });
});
