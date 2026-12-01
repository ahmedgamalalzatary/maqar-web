import AsyncStorage from '@react-native-async-storage/async-storage';
import { fireEvent, screen } from '@testing-library/react-native';
import { apiFetch, apiUpload } from '@/core/api/api';
import { appBuild, blockApp, checkAppVersion, dismissUpdate, useAppUpdate } from '@/core/version/app-update';
import { ForceUpdateScreen, UpdatePrompt } from '@/core/version/version-gate';
import { renderWithProviders } from '../../utils/render';

const mockUpload = jest.fn();
jest.mock('expo-file-system', () => ({
  UploadType: { MULTIPART: 1 },
  File: jest.fn().mockImplementation(() => ({ upload: (...args: unknown[]) => mockUpload(...args) })),
}));

// This install's app config, as app.config.ts builds it on CI.
const STORE = { android: { versionCode: 140 }, ios: { buildNumber: '141' } };

const policy = (minBuild: number, latestBuild: number) => async () => ({ android: { minBuild, latestBuild }, ios: { minBuild: 1, latestBuild: 1 } });
const android = (build: number) => ({ build, platform: 'android' as const });

const fetchMock = jest.fn();
beforeEach(async () => {
  useAppUpdate.setState({ blocked: false, offered: false, latest: 0 });
  await AsyncStorage.clear();
  fetchMock.mockReset();
  global.fetch = fetchMock as unknown as typeof fetch;
});
afterEach(() => jest.restoreAllMocks());

describe('the app version check', () => {
  it("reads this install's store build and platform; a build with no number sends only its platform; the web has none", () => {
    expect(appBuild(STORE, 'android')).toEqual({ build: 140, platform: 'android' });
    expect(appBuild(STORE, 'ios')).toEqual({ build: 141, platform: 'ios' });
    expect(appBuild({}, 'android')).toEqual({ build: null, platform: 'android' });
    expect(appBuild({ ios: { buildNumber: 'x' } }, 'ios')).toEqual({ build: null, platform: 'ios' });
    expect(appBuild(STORE, 'web')).toBeNull();
  });

  it('below the lowest locks the app; at it, tells once per newer build; at the latest, nothing', async () => {
    await checkAppVersion(policy(10, 14), android(9));
    expect(useAppUpdate.getState()).toMatchObject({ blocked: true, offered: false });

    await checkAppVersion(policy(10, 14), android(12));
    expect(useAppUpdate.getState()).toMatchObject({ blocked: false, offered: true });
    await dismissUpdate();
    await checkAppVersion(policy(10, 14), android(12));
    expect(useAppUpdate.getState().offered).toBe(false);
    // A newer build tells again.
    await checkAppVersion(policy(10, 15), android(12));
    expect(useAppUpdate.getState().offered).toBe(true);

    await checkAppVersion(policy(10, 15), android(15));
    expect(useAppUpdate.getState()).toMatchObject({ blocked: false, offered: false });
    // No build number (a local build): nothing to check.
    await checkAppVersion(policy(10, 15), { build: null, platform: 'android' });
    expect(useAppUpdate.getState()).toMatchObject({ blocked: false, offered: false });
  });

  it('a check still reading what the user has seen neither reopens a dismissed prompt nor clears a newer lock', async () => {
    useAppUpdate.setState({ offered: true, latest: 14 });
    let release!: () => void;
    const slow = () => new Promise<null>((resolve) => (release = () => resolve(null)));
    jest.spyOn(AsyncStorage, 'getItem').mockImplementationOnce(slow);
    const pending = checkAppVersion(policy(10, 14), android(12));
    await Promise.resolve();
    await dismissUpdate();
    release();
    await pending;
    expect(useAppUpdate.getState().offered).toBe(false);

    jest.spyOn(AsyncStorage, 'getItem').mockImplementationOnce(slow);
    const older = checkAppVersion(policy(10, 15), android(12));
    await Promise.resolve();
    blockApp();
    release();
    await older;
    expect(useAppUpdate.getState().blocked).toBe(true);
  });

  it('sends the build and platform on every call, and a 426 answer locks the app', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ statusCode: 426, code: 'UPGRADE_REQUIRED', message: 'update' }), { status: 426 }));
    await expect(apiFetch('/areas')).rejects.toMatchObject({ status: 426 });
    const headers = fetchMock.mock.calls[0][1].headers as Headers;
    // jest runs as iOS; its app config has no store build, so only the platform goes.
    expect(headers.get('x-app-platform')).toBe('ios');
    expect(useAppUpdate.getState().blocked).toBe(true);
  });

  it('a file upload sends the platform too, and its 426 locks the app', async () => {
    mockUpload.mockResolvedValue({ status: 426, body: JSON.stringify({ statusCode: 426, code: 'UPGRADE_REQUIRED', message: 'update' }) });
    await expect(apiUpload('/uploads', { uri: 'file:///a.jpg', field: 'file', type: 'image/jpeg' })).rejects.toMatchObject({ status: 426 });
    expect(mockUpload.mock.calls[0][1].headers).toMatchObject({ 'x-app-platform': 'ios' });
    expect(useAppUpdate.getState().blocked).toBe(true);
  });

  it('the update screen tells the user to update from the store; no button, nothing closes it', async () => {
    await renderWithProviders(<ForceUpdateScreen />);
    expect(screen.getByText('حدّث التطبيق')).toBeTruthy();
    expect(screen.getByText('النسخة دي مبقتش شغالة. حدّث MQR من المتجر عشان تكمل.')).toBeTruthy();
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });

  it('"تمام" closes the prompt and remembers it for that build', async () => {
    useAppUpdate.setState({ offered: true, latest: 14 });
    await renderWithProviders(<UpdatePrompt />);
    expect(await screen.findByText('في نسخة جديدة')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'تمام' }));
    expect(useAppUpdate.getState().offered).toBe(false);
    expect(await AsyncStorage.getItem('app-update-seen:14')).toBe('1');
  });
});
