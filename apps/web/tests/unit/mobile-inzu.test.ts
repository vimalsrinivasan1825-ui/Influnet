import { describe, expect, it, vi } from 'vitest';

vi.mock('@react-native-async-storage/async-storage', () => ({ default: { getItem: async () => null, setItem: async () => {} } }));
vi.mock('../../../mobile/lib/logger', () => ({ logger: { warn: () => {} } }));

import { isNewYear, openingTalk, signupCue } from '../../../mobile/lib/inzu';

const before = Date.UTC(2026, 11, 31, 18, 29, 59);
const midnight = Date.UTC(2026, 11, 31, 18, 30);
const request = [{ key: 'request', title: 'New request', body: '₹60,000 · Mint & Co' }];
const talk = (over: object) => openingTalk({ items: [], name: 'Sourav', isCreator: true, seen: ['met'], now: before, ...over });

describe('Inzu', () => {
  it('knows midnight in India, and stops after three days', () => {
    expect(isNewYear(before)).toBe(false);
    expect(isNewYear(midnight)).toBe(true);
    expect(isNewYear(midnight + 3 * 86_400_000)).toBe(false);
  });

  it('says Happy New Year once, and still names what is waiting', () => {
    expect(talk({ now: midnight, items: request })).toMatchObject({ mood: 'cheer', say: 'Happy New Year, Sourav!', more: "I'm Inzu. A brand wrote to you!" });
    expect(talk({ now: midnight, seen: ['met', 'ny27'] })).toBeNull();
  });

  it('names the step itself when he is also introducing himself', () => {
    expect(talk({ seen: [], items: [{ key: 'project-7', title: 'Shoot the content', body: '' }] })?.more).toBe('Your turn: Shoot the content');
  });

  it('introduces himself once, then only speaks when something waits', () => {
    expect(talk({ seen: [] })?.say).toBe("Hi, I'm Inzu!");
    expect(talk({})).toBeNull();
    expect(talk({ items: request })).toMatchObject({ say: 'A brand wrote to you!', more: '₹60,000 · Mint & Co' });
    expect(talk({ items: [{ key: 'project-7', title: 'Shoot the content', body: '' }, ...request] })?.more).toBe('Shoot the content, and 1 more');
  });

  it('keeps every sign-up line short, and offers a free name for a taken one', () => {
    const base = { name: '', username: '', availability: 'idle', onUse: () => {}, password: '' };
    const used: string[] = [];
    const taken = signupCue({ ...base, title: 'Claim your', username: 'arjun', availability: 'taken', free: 'arjunnair', onUse: (u) => used.push(u) });
    taken?.options?.[0].onPress();
    expect(used).toEqual(['arjunnair']);
    for (const title of ['First, what should', 'Claim your', 'Tell us about', 'Create your', 'Verify your', 'Never miss', 'Add your', 'Your rate', 'Where are']) {
      const cue = signupCue({ ...base, title });
      expect(cue, title).not.toBeNull();
      expect(cue!.say.split(' ').length, title).toBeLessThanOrEqual(7);
    }
  });
});
