import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@react-native-async-storage/async-storage', () => ({ default: { getItem: async () => null, setItem: async () => {} } }));

// Not a plain import: the website's build server has no phone packages, so it must not read this file.
const FILE = '../../../mobile/lib/inzu';
const { inzuSwitch, isNewYear, openingTalk, signupCue, useInzu } = await import(/* @vite-ignore */ FILE);

const before = Date.UTC(2026, 11, 31, 18, 29, 59);
const midnight = Date.UTC(2026, 11, 31, 18, 30);
const request = [{ key: 'request', title: 'New request', body: '₹60,000 · Mint & Co' }];
const talk = (over: object) => openingTalk({ items: [], name: 'Sourav', isCreator: true, seen: ['met'], now: before, ...over });

describe('Inzu', () => {
  it('stays away until midnight, comes by himself then, and goes when switched off', () => {
    vi.useFakeTimers({ now: midnight - 60_000 });
    inzuSwitch(true, true);
    expect(useInzu.getState().on).toBe(true); // the preview app
    inzuSwitch(true);
    expect(useInzu.getState().on).toBe(false);
    vi.advanceTimersByTime(61_000);
    expect(useInzu.getState().on).toBe(true);
    inzuSwitch(undefined);
    expect(useInzu.getState().on).toBe(true);
    inzuSwitch(false);
    expect(useInzu.getState().on).toBe(false);
    vi.useRealTimers();
  });

  it('knows midnight in India, and stops after three days', () => {
    expect(isNewYear(before)).toBe(false);
    expect(isNewYear(midnight)).toBe(true);
    expect(isNewYear(midnight + 3 * 86_400_000)).toBe(false);
  });

  it('says Happy New Year once, and still names what is waiting', () => {
    expect(talk({ now: midnight, items: request })).toMatchObject({ mood: 'cheer', say: 'Happy New Year, Sourav!', more: 'A brand wrote to you!' });
    expect(talk({ now: midnight, seen: ['met', 'ny27'] })).toBeNull();
  });

  it('is revealed once, before anything else, and says what waits after it', () => {
    expect(talk({ seen: [], items: request })).toMatchObject({ reveal: true, say: "Hi, I'm Inzu!" });
    expect(talk({ seen: [], now: midnight })).toMatchObject({ reveal: true, mood: 'cheer', say: 'Happy New Year, Sourav!' });
    expect(talk({ items: request })).not.toHaveProperty('reveal');
  });

  it('introduces himself once, then only speaks when something waits', () => {
    expect(talk({ seen: [] })?.say).toBe("Hi, I'm Inzu!");
    expect(talk({})).toBeNull();
    expect(talk({ items: request })).toMatchObject({ say: 'A brand wrote to you!', more: '₹60,000 · Mint & Co' });
    expect(talk({ items: [{ key: 'project-7', title: 'Shoot the content', body: '' }, ...request] })?.more).toBe('Shoot the content, and 1 more');
  });

  it('says something on every step of both sign-ups', () => {
    for (const who of ['creator', 'business']) {
      const steps = readFileSync(join(__dirname, `../../../mobile/app/(auth)/signup/${who}.tsx`), 'utf8');
      const titles = [...steps.matchAll(/^\s+title: (?:otpRequired \? '([^']+)' : )?'([^']+)',$/gm)].flatMap((m) => [m[1], m[2]]).filter(Boolean);
      expect(titles.length).toBeGreaterThan(5);
      for (const title of titles) expect(signupCue({ title, name: '', username: '', availability: 'idle', onUse: () => {}, password: '' }), title).not.toBeNull();
    }
  });

  it('keeps every sign-up line short, and offers a free name for a taken one', () => {
    const base = { name: '', username: '', availability: 'idle', onUse: () => {}, password: '' };
    const used: string[] = [];
    const taken = signupCue({ ...base, title: 'Claim your', username: 'arjun', availability: 'taken', free: 'arjunnair', onUse: (u: any) => used.push(u) });
    taken?.options?.[0].onPress();
    expect(used).toEqual(['arjunnair']);
    for (const title of ['First, what should', 'Claim your', 'Tell us about', 'Create your', 'Verify your', 'Never miss', 'Add your', 'Your rate', 'Where are', 'Your mobile', 'Connect where', 'Confirm your', 'What do you', 'What does', 'How do you']) {
      const cue = signupCue({ ...base, title });
      expect(cue, title).not.toBeNull();
      expect(cue!.say.split(' ').length, title).toBeLessThanOrEqual(7);
    }
  });
});
