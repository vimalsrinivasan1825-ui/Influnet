import { beforeEach, describe, expect, it, vi } from 'vitest';

/** What people say when asked for notifications (migration 294). Signing up, there is no account to file it under yet. */
const sent: any[] = [];
const session = { profile: null as null | object };
vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
vi.mock('../../../mobile/lib/api', () => ({ endpoints: { recordPushAnswer: async (a: any) => void sent.push(a) } }));
vi.mock('../../../mobile/lib/build-info', () => ({ appVersion: () => '1.0.3' }));
vi.mock('../../../mobile/lib/session', () => ({ useSession: { getState: () => session } }));

// Not written inside import(): the website's build would then check the phone app's code too.
const FILE = '../../../mobile/lib/push-answers';

describe('answers to the notifications question', () => {
  let m: any;
  beforeEach(async () => {
    vi.resetModules();
    sent.length = 0;
    session.profile = null;
    m = await import(/* @vite-ignore */ FILE);
  });

  it('waits for the account while signing up, then goes once', () => {
    m.notePushAnswer('signup', 'refused');
    expect(sent).toEqual([]);
    m.sendPushAnswers();
    m.sendPushAnswers();
    expect(sent).toEqual([{ place: 'signup', answer: 'refused', platform: 'ios', appVersion: '1.0.3' }]);
  });

  it('goes at once for somebody signed in', () => {
    session.profile = {};
    m.notePushAnswer(m.placeOf('opened'), 'not_now');
    expect(sent).toMatchObject([{ place: 'opening', answer: 'not_now' }]);
  });
});
