import { beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_STORE_REVIEW_URL, APP_STORE_URL, IPHONE_APP_WANTED, needsAppStore } from '@influnet/core';

const h = vi.hoisted(() => ({ os: 'ios', channel: 'production', version: '1.0.2', open: vi.fn(async () => {}) }));
vi.mock('react-native', () => ({ Platform: { get OS() { return h.os; } }, Linking: { openURL: h.open } }));
vi.mock('expo-updates', () => ({ get channel() { return h.channel; } }));
vi.mock('../../../mobile/lib/build-info', () => ({ appVersion: () => h.version }));

const FILE = '../../../mobile/lib/store-update';
const BUSY = '../../../mobile/lib/popup-busy';

describe('which phones are sent to the App Store', () => {
  const ask = (version: string | null, platform = 'ios', live = true) => needsAppStore({ platform, live, version });
  it('is an App Store iPhone on an older version, and nobody else', () => {
    expect(ask('1.0.2')).toBe(true);
    expect(ask('1.0.0')).toBe(true);
    expect(ask(IPHONE_APP_WANTED)).toBe(false);
    expect(ask('1.0.10')).toBe(false);
    expect(ask('1.1')).toBe(false);
    expect(ask('1.0.2', 'android')).toBe(false);
    expect(ask('1.0.2', 'web')).toBe(false);
    expect(ask('1.0.2', 'ios', false)).toBe(false);
  });
  it('leaves a phone alone when its version is not known', () => {
    expect(ask(null)).toBe(false);
    expect(ask('')).toBe(false);
    expect(ask('unknown')).toBe(false);
  });
  it('opens our own page in the store', () => {
    expect(APP_STORE_URL).toMatch(/^https:\/\/apps\.apple\.com\/app\/id\d+$/);
    expect(APP_STORE_REVIEW_URL).toBe(`${APP_STORE_URL}?action=write-review`);
  });
});

describe('the "Update Influnet" card', () => {
  const load = async () => {
    vi.resetModules();
    return { m: (await import(/* @vite-ignore */ FILE)) as any, busy: ((await import(/* @vite-ignore */ BUSY)) as any).usePopupBusy };
  };
  beforeEach(() => {
    Object.assign(h, { os: 'ios', channel: 'production', version: '1.0.2' });
    h.open.mockClear();
  });

  it('is due at each opening, holds the other pop-ups back, and frees them after', async () => {
    const { m, busy } = await load();
    expect(m.useStoreUpdate.getState().due).toBe(true);
    m.showStoreUpdate();
    expect(m.useStoreUpdate.getState()).toMatchObject({ due: false, up: true });
    expect(busy.getState().asking).toBe(true);
    m.closeStoreUpdate();
    expect(m.useStoreUpdate.getState()).toMatchObject({ due: false, up: false });
    expect(busy.getState().asking).toBe(false);
    m.askForStoreUpdate();
    expect(m.useStoreUpdate.getState().due).toBe(true);
    expect(h.open).not.toHaveBeenCalled();
  });

  it('is still due when the screen changed under it before anybody answered', async () => {
    const { m, busy } = await load();
    m.showStoreUpdate();
    m.storeUpdateAway();
    expect(m.useStoreUpdate.getState()).toMatchObject({ due: true, up: false });
    expect(busy.getState().asking).toBe(false);
    m.closeStoreUpdate();
    m.storeUpdateAway();
    expect(m.useStoreUpdate.getState().due).toBe(true);
  });

  it('opens the App Store from its button', async () => {
    const { m } = await load();
    m.showStoreUpdate();
    m.openAppStore();
    expect(h.open).toHaveBeenCalledWith(APP_STORE_URL);
    expect(m.useStoreUpdate.getState().up).toBe(false);
  });

  it('never frees the pop-ups while the notifications card is the one asking', async () => {
    const { m, busy } = await load();
    busy.setState({ asking: true });
    m.closeStoreUpdate();
    expect(busy.getState().asking).toBe(true);
  });

  it.each([['ios', 'production', IPHONE_APP_WANTED], ['android', 'production', '1.0.2'], ['ios', 'preview', '1.0.2']])(
    'does nothing on %s, %s, %s',
    async (os, channel, version) => {
      Object.assign(h, { os, channel, version });
      const { m } = await load();
      m.askForStoreUpdate();
      expect(m.useStoreUpdate.getState().due).toBe(false);
    },
  );
});
