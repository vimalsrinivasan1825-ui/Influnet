import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * apps/mobile/lib/meta.ts runs while the app is starting, so an error there stops
 * the app from opening. The dev build contains the Meta SDK but no Meta app ID,
 * and reading its logger then throws (2026-12-23: every dev update failed to
 * start and phones showed the old design).
 */
const state = vi.hoisted(() => ({ channel: 'preview' as string | null, reads: 0, throws: true }));

vi.mock('expo', () => ({ requireOptionalNativeModule: () => null }));
vi.mock('expo-updates', () => ({
  get channel() {
    return state.channel;
  },
}));
vi.mock('react-native', () => ({
  Platform: { OS: 'android' },
  AppState: { currentState: 'active', addEventListener: vi.fn() },
  NativeModules: {
    FBAccessToken: {},
    FBSettings: {},
    get FBAppEventsLogger() {
      state.reads += 1;
      if (state.throws) throw new Error('The SDK has not been initialized');
      return {};
    },
  },
}));

// Held in a variable so the web type check does not follow it into the mobile app,
// whose React Native types clash with the web's.
const META = '../../../mobile/lib/meta';
const load = () =>
  import(/* @vite-ignore */ META) as Promise<{
    initMeta: () => void;
    forwardToMeta: (event: string) => void;
  }>;

describe('Meta SDK at app start', () => {
  beforeEach(() => {
    vi.resetModules();
    state.reads = 0;
    state.throws = true;
  });

  it('never touches the SDK outside the production build', async () => {
    state.channel = 'preview';
    const meta = await load();
    expect(() => meta.initMeta()).not.toThrow();
    expect(() => meta.forwardToMeta('signup_completed')).not.toThrow();
    expect(state.reads).toBe(0);
  });

  it('starts even if the SDK throws in a production build', async () => {
    state.channel = 'production';
    const meta = await load();
    expect(() => meta.initMeta()).not.toThrow();
    expect(state.reads).toBe(1);
  });
});
