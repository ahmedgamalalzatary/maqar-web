// The app version check (docs/app-version-check.md, as built in Wassal). The app sends its store build
// number (Android's versionCode, iOS's buildNumber) and platform on every call. Each platform's lowest
// working build and latest build are set in the API's code (app-version.policy.ts) and change with a
// deploy, not from the dashboard. Below the lowest the API refuses the call (426 UPGRADE_REQUIRED) and
// the app shows a screen that cannot be closed, telling the user to update from the store; below the
// latest it says so once per new build. Calls without the build are let through, except from a phone
// build made before this check (2026-12-01: that build is refused too, so its users must update).

export const APP_PLATFORMS = ['android', 'ios'] as const;
export type AppPlatform = (typeof APP_PLATFORMS)[number];

/** Request headers, lower-case as Node reads them. */
export const APP_VERSION_HEADERS = { build: 'x-app-build', platform: 'x-app-platform' } as const;

/** The `code` of a 426 answer: this build is below the lowest working one. */
export const UPGRADE_REQUIRED = 'UPGRADE_REQUIRED';

export interface PlatformVersion {
  /** Builds below this are refused. */
  minBuild: number;
  /** Builds below this are told a newer one exists. */
  latestBuild: number;
}

/** GET /v1/app/version-policy */
export type VersionPolicy = Record<AppPlatform, PlatformVersion>;

/** Google Play's highest versionCode. */
export const APP_BUILD_MAX = 2_100_000_000;

export function versionStatus(build: number, p: PlatformVersion): 'blocked' | 'update' | 'ok' {
  if (build < p.minBuild) return 'blocked';
  return build < p.latestBuild ? 'update' : 'ok';
}

/** The build header, or null when it is missing or not a whole number from 1. */
export function readAppBuild(raw: string | undefined): number | null {
  if (!raw || !/^\d{1,10}$/.test(raw)) return null;
  const n = Number(raw);
  return n >= 1 && n <= APP_BUILD_MAX ? n : null;
}

/** A policy the code may ship: whole builds from 1, the latest never below the lowest. */
export function policyProblem(policy: VersionPolicy): string | null {
  for (const p of APP_PLATFORMS) {
    const { minBuild, latestBuild } = policy[p];
    if (![minBuild, latestBuild].every((n) => Number.isInteger(n) && n >= 1 && n <= APP_BUILD_MAX)) return `${p}: builds are whole numbers from 1`;
    if (latestBuild < minBuild) return `${p}: the latest build is below the lowest`;
  }
  return null;
}

/**
 * For a call that sent no platform header: the platform of a phone build from before the check,
 * known by React Native's HTTP client (OkHttp on Android, CFNetwork on iOS), else null. Browsers
 * (the dashboard, the website), scripts and servers send other user agents.
 */
export function uncheckedPhoneBuild(userAgent: string | undefined): AppPlatform | null {
  if (!userAgent) return null;
  if (userAgent.toLowerCase().startsWith('okhttp/')) return 'android';
  if (userAgent.includes('CFNetwork/') && !userAgent.startsWith('Mozilla/')) return 'ios';
  return null;
}
