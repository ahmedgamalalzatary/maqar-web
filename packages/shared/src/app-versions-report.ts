// The app versions report (2026-12-02, as built in Wassal): how many accounts used each app build
// lately, so an old build is kept working until nobody is on it, and minBuild is raised only when the
// accounts it would lock out are few or none. The API keeps each account's last build, platform and
// when it last called with them (users.app_*), from the headers the app sends on every call. Guests
// (no account) are not counted.
import { APP_PLATFORMS, type AppPlatform, type VersionPolicy, versionStatus } from './app-version.js';

/** "Active": called the API with that build within this many days. */
export const APP_ACTIVE_DAYS = 30;

/** The API rewrites an account's same build and platform at most this often. */
export const APP_SEEN_EVERY_MS = 6 * 60 * 60 * 1000;

/** The account types the app serves (admins use the dashboard only). */
export const APP_USER_ROLES = ['client', 'agent'] as const;
export type AppUserRole = (typeof APP_USER_ROLES)[number];

/** Accounts of one role last seen on one build. */
export interface AppBuildCount {
  platform: AppPlatform;
  build: number;
  role: AppUserRole;
  users: number;
}

/** One build of one platform. */
export interface AppVersionRow {
  platform: AppPlatform;
  build: number;
  /** Against the policy now: refused, told to update, or current. */
  status: 'blocked' | 'update' | 'ok';
  clients: number;
  agents: number;
  users: number;
  /** Accounts on older builds of the platform: the ones locked out if the lowest build became this one. */
  older: number;
}

/** GET /v1/admin/app-versions */
export interface AppVersionsReport {
  days: number;
  policy: VersionPolicy;
  rows: AppVersionRow[];
}

const ROLE_COLUMN = { client: 'clients', agent: 'agents' } as const;

/** One row per platform and build, each platform's newest build first. */
export function appVersionRows(counts: AppBuildCount[], policy: VersionPolicy): AppVersionRow[] {
  const rows = new Map<string, AppVersionRow>();
  for (const c of counts) {
    const key = `${c.platform}:${c.build}`;
    let row = rows.get(key);
    if (!row) {
      row = { platform: c.platform, build: c.build, status: versionStatus(c.build, policy[c.platform]), clients: 0, agents: 0, users: 0, older: 0 };
      rows.set(key, row);
    }
    row[ROLE_COLUMN[c.role]] += c.users;
    row.users += c.users;
  }
  const sorted = [...rows.values()].sort((a, b) => APP_PLATFORMS.indexOf(a.platform) - APP_PLATFORMS.indexOf(b.platform) || b.build - a.build);
  for (const p of APP_PLATFORMS) {
    let below = 0;
    for (const row of sorted.filter((r) => r.platform === p).reverse()) {
      row.older = below;
      below += row.users;
    }
  }
  return sorted;
}

export type AppVersionTotals = Record<AppPlatform, { users: number; latest: number; older: number }>;

/** Per platform: every active account, those on the latest build (or newer), and those on an older one. */
export function appVersionTotals(rows: AppVersionRow[]): AppVersionTotals {
  const totals = Object.fromEntries(APP_PLATFORMS.map((p) => [p, { users: 0, latest: 0, older: 0 }])) as AppVersionTotals;
  for (const r of rows) {
    const t = totals[r.platform];
    t.users += r.users;
    if (r.status === 'ok') t.latest += r.users;
    else t.older += r.users;
  }
  return totals;
}
