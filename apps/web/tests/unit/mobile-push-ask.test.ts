import { beforeEach, describe, expect, it, vi } from 'vitest';

/** Asking a creator for notifications at each opening (apps/mobile/lib/push-prompt.ts). */
const h = vi.hoisted(() => ({ os: 'undetermined', sync: vi.fn(), settings: vi.fn(async () => {}), saved: new Map<string, string>() }));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: async (k: string) => h.saved.get(k) ?? null, setItem: async (k: string, v: string) => void h.saved.set(k, v) },
}));
vi.mock('expo-device', () => ({ isDevice: true }));
vi.mock('react-native', () => ({ Linking: { openSettings: h.settings } }));
vi.mock('../../../mobile/lib/session', () => ({ useSession: { getState: () => ({ session: { user: { id: 'u1' } } }) } }));
vi.mock('../../../mobile/lib/push-answers', () => ({ notePushAnswer: () => {}, placeOf: () => 'opening' }));
vi.mock('../../../mobile/lib/push', () => ({ askQuietly: async () => false, getPushOsStatus: async () => h.os, syncPushToken: h.sync }));

const FILE = '../../../mobile/lib/push-prompt';
const BUSY = '../../../mobile/lib/popup-busy';

describe('asking a creator at each opening', () => {
  let m: any, busy: any;
  const state = () => m.usePushPromptStore.getState();
  beforeEach(async () => {
    vi.resetModules();
    h.os = 'undetermined';
    h.saved.clear();
    h.sync.mockReset();
    h.settings.mockClear();
    m = await import(/* @vite-ignore */ FILE);
    busy = ((await import(/* @vite-ignore */ BUSY)) as any).usePopupBusy;
  });

  it('asks, holds the other pop-ups back, and frees them after', async () => {
    await m.askIfPushOff(() => true);
    expect(state()).toMatchObject({ moment: 'opened', how: 'ask', due: null });
    expect(busy.getState().asking).toBe(true);
    await m.dismissPushPrompt();
    expect(state().moment).toBeNull();
    expect(busy.getState().asking).toBe(false);
  });

  it('asks once in an opening, and again in every later one, however often they said no', async () => {
    for (let i = 0; i < 5; i++) {
      await m.askIfPushOff(() => true);
      expect(state().moment).toBe('opened');
      await m.dismissPushPrompt();
      await m.askIfPushOff(() => true);
      expect(state().moment).toBeNull();
      m.askForPushSoon('opened');
    }
    expect(h.saved.size).toBe(0);
  });

  it('turns them on with the phone\'s question, or opens Settings after a no', async () => {
    await m.askIfPushOff(() => true);
    await m.acceptPushPrompt();
    expect(h.sync).toHaveBeenCalledWith({ prompt: true });
    h.os = 'denied';
    m.askForPushSoon('verified');
    await m.askIfPushOff(() => true);
    expect(state()).toMatchObject({ moment: 'verified', how: 'settings' });
    await m.acceptPushPrompt();
    expect(h.settings).toHaveBeenCalledTimes(1);
    expect(h.sync).toHaveBeenCalledTimes(1);
  });

  it('says nothing once they are on', async () => {
    h.os = 'granted';
    await m.askIfPushOff(() => true);
    expect(state()).toMatchObject({ moment: null, due: null });
  });

  it('keeps for later what it could not show', async () => {
    await m.askIfPushOff(() => false);
    expect(state()).toMatchObject({ moment: null, due: 'opened' });
  });
});
