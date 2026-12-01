import type { VersionPolicy } from '@mqr/shared';

/**
 * The app version policy (docs/app-version-check.md): in the code, changed with a deploy, not a
 * dashboard setting. The numbers are store build numbers (Android's versionCode, iOS's buildNumber):
 * each CI build's number is main's commit count, shown in its run log ("Build number: …").
 *
 * - latestBuild: builds below it are told once that a newer one exists.
 * - minBuild: builds below it are refused (426) and see the update screen, which cannot be closed.
 *
 * To release: ship the build, then raise latestBuild to its number and deploy. Raise minBuild only
 * when older builds must stop (an API change they cannot handle, a security fix), and never above a
 * build people can actually get from the store, or everyone is locked out until the next deploy.
 *
 * Phone builds from before this check send no build at all; the middleware refuses them whatever
 * this says (2026-12-01).
 */
export const APP_VERSION_POLICY: VersionPolicy = {
  android: { minBuild: 1, latestBuild: 1 },
  ios: { minBuild: 1, latestBuild: 1 },
};
