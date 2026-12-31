import { beforeEach, describe, expect, it, vi } from 'vitest';

/** Asked while signing up (owner, 2026-12-31), so Home must not ask again a minute later. */
vi.mock('@react-native-async-storage/async-storage', () => ({ default: { getItem: async () => null, setItem: async () => {} } }));
vi.mock('expo-device', () => ({ isDevice: true }));
vi.mock('react-native', () => ({ Linking: { openSettings: async () => {} } }));
vi.mock('../../../mobile/node_modules/react/index.js', () => import('react'));
vi.mock('../../../mobile/lib/session', () => ({ useSession: { getState: () => ({ session: { user: { id: 'u1' } } }) } }));
vi.mock('../../../mobile/lib/push', () => ({ getPushOsStatus: async () => 'undetermined', askQuietly: async () => false, syncPushToken: async () => {} }));
vi.mock('../../../mobile/lib/push-answers', () => ({ notePushAnswer: () => {}, placeOf: () => 'opening' }));

const PROMPT = '../../../mobile/lib/push-prompt';

describe('the notifications card after signing up', () => {
  let m: any;
  const shown = async () => {
    await m.askIfPushOff(() => true);
    return m.usePushPromptStore.getState().moment;
  };
  beforeEach(async () => {
    vi.resetModules();
    m = await import(/* @vite-ignore */ PROMPT);
  });

  it('asks somebody who logs in', async () => {
    m.askOnOpening(false);
    m.askOnOpening(true);
    expect(await shown()).toBe('opened');
  });

  it('leaves alone somebody who answered while signing up, until the next opening', async () => {
    m.askOnOpening(false);
    m.answeredInSignup();
    m.askOnOpening(true);
    expect(await shown()).toBeNull();
    m.askForPushSoon('opened');
    expect(await shown()).toBe('opened');
  });
});
