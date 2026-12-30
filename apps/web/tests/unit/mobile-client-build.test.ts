import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseBuildHeader } from '@/lib/account-sessions';

const phone = { os: 'ios', app: { nativeApplicationVersion: '1.0.3', nativeBuildVersion: '17' } as object | null };
const updates = { isEmbeddedLaunch: false, updateId: '01a2c666-6237-74a8-94cb-c3ae2b189f78', createdAt: new Date('2026-12-30T10:02:08.311Z') };
vi.mock('expo', () => ({ requireOptionalNativeModule: () => phone.app }));
// What an update for iPhone 1.0.3 really carries: app.json's shared version.
vi.mock('expo-constants', () => ({ default: { expoConfig: { version: '1.0.2' } } }));
vi.mock('expo-device', () => ({ osVersion: '26.1' }));
vi.mock('expo-updates', () => updates);
vi.mock('react-native', () => ({ Platform: { get OS() { return phone.os; } } }));

// By variable, so the website's type check does not follow them into React Native.
const INFO = '../../../mobile/lib/build-info';
const BUILD = '../../../mobile/lib/client-build';
const load = async (): Promise<{ appVersion: () => string | null; clientBuildLabel: () => string | undefined }> => ({
  ...(await import(/* @vite-ignore */ INFO)),
  ...(await import(/* @vite-ignore */ BUILD)),
});

describe('what the app says it runs', () => {
  afterEach(() => { phone.os = 'ios'; phone.app = { nativeApplicationVersion: '1.0.3', nativeBuildVersion: '17' }; });

  it('names the installed version, not the shared one in app.json', async () => {
    const { appVersion } = await load();
    expect(appVersion()).toBe('1.0.3');
    phone.app = null;
    expect(appVersion()).toBe('1.0.2');
  });

  it('sends a header the server reads back whole', async () => {
    const { clientBuildLabel } = await load();
    expect(parseBuildHeader(clientBuildLabel()!)).toMatchObject({
      version: '1.0.3', build: '17', os: '26.1', update: updates.updateId, updatedAt: '2026-12-30T10:02:08.311Z',
    });
  });

  it('sends nothing from a browser', async () => {
    phone.os = 'web';
    const { clientBuildLabel } = await load();
    expect(clientBuildLabel()).toBeUndefined();
  });
});
