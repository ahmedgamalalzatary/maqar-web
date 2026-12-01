import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppVersionService } from '../../src/modules/app-version/app-version.service.js';
import { APP_VERSION_POLICY } from '../../src/modules/app-version/app-version.policy.js';
import { createTestApp } from '../utils/app.js';

const OKHTTP = 'okhttp/4.12.0';
const IOS_APP = 'MQR/135 CFNetwork/1568.100.1 Darwin/24.0.0';
const BROWSER = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36';

describe('the app version check (e2e)', () => {
  let app: INestApplication<App>;
  const http = () => request(app.getHttpServer());
  const asBuild = (path: string, build: string, platform = 'android') =>
    http().get(path).set('User-Agent', OKHTTP).set('x-app-build', build).set('x-app-platform', platform);
  const as = (path: string, userAgent: string) => http().get(path).set('User-Agent', userAgent);

  beforeAll(async () => {
    app = await createTestApp();
  });
  afterEach(() => vi.restoreAllMocks());
  afterAll(async () => {
    await app.close();
  });

  it("serves the code's policy to anyone; it ships telling nobody", async () => {
    expect((await http().get('/v1/app/version-policy').expect(200)).body).toEqual(APP_VERSION_POLICY);
    expect(APP_VERSION_POLICY).toEqual({ android: { minBuild: 1, latestBuild: 1 }, ios: { minBuild: 1, latestBuild: 1 } });
  });

  it('a build below the lowest gets 426 on any call, before sign-in checks; the policy and health still answer', async () => {
    // The policy a later release would set in app-version.policy.ts.
    vi.spyOn(app.get(AppVersionService), 'policy').mockReturnValue({ android: { minBuild: 10, latestBuild: 14 }, ios: { minBuild: 1, latestBuild: 1 } });
    await asBuild('/v1/areas', '9')
      .expect(426)
      .expect(({ body }) => expect(body).toMatchObject({ statusCode: 426, code: 'UPGRADE_REQUIRED', error: 'Upgrade Required' }));
    await asBuild('/v1/me', '9').expect(426);
    await asBuild('/v1/app/version-policy', '9').expect(200);
    await asBuild('/v1/health', '9').expect(200);
    // Express matches paths whatever their case, so the open ones do too (Wassal review fix).
    await asBuild('/v1/App/Version-Policy', '9').expect(200);
    await asBuild('/v1/HEALTH', '9').expect(200);
    // ...but only those paths, not ones that start the same.
    await asBuild('/v1/healthy', '9').expect(426);

    // At the lowest or above, below the latest: served; the app tells the user on its own.
    await asBuild('/v1/areas', '10').expect(200);
    // Another platform has its own lowest build.
    await asBuild('/v1/areas', '9', 'ios').expect(200);
  });

  it('refuses the phone builds from before the check, which send no build; their message says to update', async () => {
    const res = await as('/v1/areas', OKHTTP).expect(426);
    expect(res.body).toMatchObject({ code: 'UPGRADE_REQUIRED' });
    // The old builds show the message as it comes, so it is in both languages.
    expect(res.body.message).toMatch(/حدّث/);
    expect(res.body.message).toMatch(/update/i);
    await as('/v1/me', IOS_APP).expect(426);
    await http().post('/v1/auth/sign-in').set('User-Agent', OKHTTP).send({ email: 'a@b.co', password: 'x' }).expect(426);
    // They can still reach the policy and the health check.
    await as('/v1/health', OKHTTP).expect(200);
    await as('/v1/app/version-policy', IOS_APP).expect(200);
  });

  it('never refuses calls that are not from a phone build: browsers, scripts, a build with only its platform', async () => {
    await as('/v1/areas', BROWSER).expect(200);
    await as('/v1/areas', 'curl/8.5.0').expect(200);
    await http().get('/v1/areas').expect(200);
    // A phone build that knows its platform but has no number (a local debug build) is let through.
    await as('/v1/areas', OKHTTP).set('x-app-platform', 'android').expect(200);
    // A build header that is not a number is not a build.
    await as('/v1/areas', BROWSER).set('x-app-build', 'web').set('x-app-platform', 'android').expect(200);
  });
});
