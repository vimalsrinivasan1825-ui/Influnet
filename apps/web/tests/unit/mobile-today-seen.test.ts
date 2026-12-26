import { beforeAll, describe, expect, it } from 'vitest';

/** The opening card shows only when something on it is new (apps/mobile/lib/today-seen.ts). */
// A variable, so the web type check does not follow it into the mobile app.
const FILE = '../../../mobile/lib/today-seen';
const list = (lead: string[], messages: number | null = 0, more: string[] = []) => ({ lead, all: [...lead, ...more], messages });

describe('opening card', () => {
  let m: any;
  beforeAll(async () => { m = await import(/* @vite-ignore */ FILE); });

  it('shows once, then stays away until something is new', () => {
    const now = list(['proposal:1', 'project:7:brief'], 2);
    expect(m.hasNews(m.NOTHING_SEEN, now)).toBe(true);
    const seen = m.sawAll(m.NOTHING_SEEN, now);
    expect(m.hasNews(seen, now)).toBe(false);
    expect(m.hasNews(m.parseSeen(JSON.stringify(seen)), now)).toBe(false);
    expect(m.hasNews(seen, list(['proposal:2', 'project:7:brief'], 2))).toBe(true);
    expect(m.hasNews(seen, list(['proposal:1', 'project:7:review'], 2))).toBe(true);
    expect(m.hasNews(seen, list(['proposal:1', 'project:7:brief'], 3))).toBe(true);
  });
  it('is not news when something was dealt with', () => {
    const seen = m.sawAll(m.NOTHING_SEEN, list(['request:3'], 4, ['request:2']));
    expect(m.hasNews(seen, list(['request:2'], 1, ['request:1']))).toBe(false);
    expect(m.hasNews(seen, list([], 0))).toBe(false);
  });
  it('is news again when it comes back after being dealt with', () => {
    const seen = m.sawAll(m.sawAll(m.NOTHING_SEEN, list(['project:7:review'], 3)), list([], 0));
    expect(m.hasNews(seen, list(['project:7:review'], 0))).toBe(true);
    expect(m.hasNews(seen, list([], 1))).toBe(true);
  });
  it('says nothing about messages before the count has loaded', () => {
    const seen = m.sawAll(m.NOTHING_SEEN, list([], 3));
    expect(m.hasNews(seen, list([], null))).toBe(false);
    expect(m.sawAll(seen, list([], null)).messages).toBe(3);
  });
  it('survives a damaged save', () => {
    expect(m.parseSeen(null)).toEqual(m.NOTHING_SEEN);
    expect(m.parseSeen('{"ids":1}')).toEqual(m.NOTHING_SEEN);
  });
});
