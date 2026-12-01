import AsyncStorage from '@react-native-async-storage/async-storage';
import { type AppPlatform, readAppBuild, type VersionPolicy, versionStatus } from '@mqr/shared';
import { create } from 'zustand';

/** The part of the app config that holds the store build (app.config.ts sets it on CI). */
type BuildConfig = { android?: { versionCode?: number }; ios?: { buildNumber?: string } } | null | undefined;

/**
 * This install's store build (Android's versionCode, iOS's buildNumber) and platform, sent on every
 * call (docs: the version check). A local build has no number and sends only its platform, so the
 * API knows it is not a build from before the check. The web build has neither and is never checked.
 */
export function appBuild(config: BuildConfig, os: string): { build: number | null; platform: AppPlatform } | null {
  if (os === 'android') return { build: readAppBuild(String(config?.android?.versionCode ?? '')), platform: 'android' };
  if (os === 'ios') return { build: readAppBuild(config?.ios?.buildNumber), platform: 'ios' };
  return null;
}

type UpdateState = {
  /** Below the lowest working build: the whole app is the update screen. */
  blocked: boolean;
  /** A newer build exists and this one has not been told about it yet. */
  offered: boolean;
  /** The latest build the prompt is about, to remember "تمام" for it. */
  latest: number;
};

export const useAppUpdate = create<UpdateState>(() => ({ blocked: false, offered: false, latest: 0 }));

/** The prompt is remembered per latest build: it comes back only for a newer one. */
const seenKey = (latest: number) => `app-update-seen:${latest}`;

/** Bumped by every check and every lock: a check that finishes after a newer one (or a lock) is dropped. */
let generation = 0;
/** Builds the user dismissed in this run, so a check still reading storage cannot reopen the prompt. */
const dismissed = new Set<number>();

/** Any call answered 426 UPGRADE_REQUIRED: the API refuses this build, so the app locks at once. */
export function blockApp(): void {
  generation += 1;
  useAppUpdate.setState({ blocked: true, offered: false });
}

/** Reads the policy and sets the screen: blocked, the one-time prompt, or nothing. */
export async function checkAppVersion(
  read: () => Promise<VersionPolicy>,
  me: { build: number | null; platform: AppPlatform } | null,
): Promise<void> {
  if (me?.build == null) return;
  const build = me.build;
  const mine = ++generation;
  const p = (await read())[me.platform];
  if (mine !== generation) return;
  const status = versionStatus(build, p);
  if (status === 'blocked') {
    useAppUpdate.setState({ blocked: true, offered: false, latest: p.latestBuild });
    return;
  }
  const seen = status === 'update' ? await AsyncStorage.getItem(seenKey(p.latestBuild)).catch(() => null) : null;
  if (mine !== generation) return;
  useAppUpdate.setState({ blocked: false, offered: status === 'update' && !seen && !dismissed.has(p.latestBuild), latest: p.latestBuild });
}

/** "تمام" on the prompt. */
export async function dismissUpdate(): Promise<void> {
  const { latest } = useAppUpdate.getState();
  dismissed.add(latest);
  useAppUpdate.setState({ offered: false });
  await AsyncStorage.setItem(seenKey(latest), '1').catch(() => undefined);
}
