import { describe, expect, it } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  BADGES, BADGE_KEYS, LEVELS, badgeProgress, earnedDay, earnRows, levelDay, levelCount, levelCountUp, levelForFollowers,
  levelProgress, levelRange, nextCelebration, openCardDue, replyBand, starReason, starStreak, type LevelUp,
} from '@influnet/core';

const ROOT = join(__dirname, '..', '..', '..', '..');
const migrations = readdirSync(join(ROOT, 'supabase/migrations')).filter((f) => f.endsWith('.sql')).sort().reverse()
  .map((f) => readFileSync(join(ROOT, 'supabase/migrations', f), 'utf8'));

const base: LevelUp = {
  level: 2, followers: 18_400, accounts: [],
  stars: { total: 11, this_month: 11, replies_this_month: 0, opened_today: true, works: 0, verified: ['instagram'] },
  week: [], badges: [],
  progress: { requests: 0, reply_minutes: null, finished: 0, rating: null, rating_count: 0, rating_brands: 0, proven: 1, instagram: true, works: 0 },
  celebrated_level: 2, new_stars: [],
};

describe('the ladder', () => {
  it('starts each level where the database does', () => {
    const marker = 'CREATE OR REPLACE FUNCTION public.creator_level_floors()';
    const body = migrations.find((m) => m.includes(marker))!.split(marker)[1].split('$$')[1];
    expect(LEVELS.map((l) => l.floor)).toEqual(body.match(/\d+/g)!.map(Number));
  });
  it('numbers the levels 1 to 10', () => expect(LEVELS.map((l) => l.level)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]));
  it('puts a creator on the right side of a boundary', () => {
    expect(levelForFollowers(24_999).name).toBe('On the Radar');
    expect(levelForFollowers(25_000).name).toBe('Scroll Stopper');
    expect(levelForFollowers(0).name).toBe('Debut');
    expect(levelForFollowers(80_000_000).name).toBe('GOAT');
  });
  it('measures progress inside the level, not from zero', () => {
    expect(levelProgress(2, 17_500)).toMatchObject({ fraction: 0.5, toGo: 7_500, next: { name: 'Scroll Stopper' } });
    expect(levelProgress(10, 9_000_000)).toEqual({ next: null, fraction: 1, toGo: 0 });
  });
  it('writes ranges people can read', () => {
    expect(LEVELS.map(levelRange)).toEqual(['Under 10K', '10K to 25K', '25K to 50K', '50K to 100K', '100K to 500K', '500K to 750K', '750K to 1M', '1M to 3M', '3M to 5M', '5M and more']);
  });
});

describe('counts', () => {
  it('never rounds somebody up into the next level', () => {
    expect(levelCount(9_996)).toBe('9.9K');
    expect(levelCount(999_999)).toBe('999K');
    expect(levelCount(18_400)).toBe('18.4K');
    expect(levelCount(1_200_000)).toBe('1.2M');
  });
  it('never promises a level for fewer followers than it takes', () => {
    expect(levelCountUp(6_601)).toBe('6.7K');
    expect(levelCountUp(6_600)).toBe('6.6K');
    expect(levelCountUp(4)).toBe('4');
  });
});

describe("today's star on opening the app", () => {
  it('comes once a day', () => {
    expect(openCardDue(null, '2026-12-25')).toBe(true);
    expect(openCardDue('2026-12-25', '2026-12-25')).toBe(false);
    expect(openCardDue('2026-12-31', '2027-01-01')).toBe(true);
    // A phone whose clock was once ahead must not go quiet for good.
    expect(openCardDue('2030-01-01', '2026-12-25')).toBe(true);
  });
});

describe('badges', () => {
  it('are the ones the database knows', () => {
    const list = migrations.find((m) => m.includes('CREATE TABLE IF NOT EXISTS public.creator_badges'))!.match(/badge IN \(([^)]*)\)/)![1];
    expect([...list.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]).sort()).toEqual([...BADGE_KEYS].sort());
    expect(BADGES.map((b) => b.key)).toEqual([...BADGE_KEYS]);
  });
  it('never shows a locked badge as finished', () => {
    const p = { ...base.progress, requests: 20, reply_minutes: 400, rating: 4.2, rating_brands: 9 };
    for (const k of ['fast_replier', 'top_rated'] as const) {
      const b = badgeProgress(k, p);
      expect(b.done).toBeLessThan(b.of);
    }
    expect(badgeProgress('fast_replier', p).label).toBe('You usually reply within 12 hours');
    expect(badgeProgress('top_rated', p).label).toBe('You are at 4.2 out of 5');
  });
  it('every picture exists on the web and in the app', () => {
    for (const k of [...LEVELS.map((l) => l.key), ...BADGE_KEYS]) {
      expect(existsSync(join(ROOT, `apps/web/public/level-up/${k}.webp`)), `web ${k}`).toBe(true);
      expect(existsSync(join(ROOT, `apps/mobile/assets/level-up/${k}.webp`)), `mobile ${k}`).toBe(true);
    }
  });
});

describe('earned dates', () => {
  it('are the day it was in India', () => {
    expect(earnedDay('2026-12-24T18:29:59Z')).toBe('24 Dec 2026');
    expect(earnedDay('2026-12-31T18:30:00+00:00')).toBe('1 Jan 2027');
    expect([earnedDay(null), earnedDay('soon')]).toEqual([null, null]);
  });
  it('say nothing for a level nobody recorded, or an older server', () => {
    const l = { level_dates: [{ level: 2, reached_at: '2026-12-25T06:00:00Z' }] };
    expect([levelDay(l, 2), levelDay(l, 1), levelDay({}, 2)]).toEqual(['25 Dec 2026', null, null]);
  });
});

describe('reply time', () => {
  it('says it in a band', () => {
    expect([0, 60, 61, 300, 720, 1440, 525_600].map(replyBand)).toEqual([
      'Within 1 hour', 'Within 1 hour', 'Within 5 hours', 'Within 5 hours', 'Within 12 hours', 'Within a day', 'More than a day']);
    expect(replyBand(null)).toBeNull();
  });
});

describe('celebrations', () => {
  const badge = (key: (typeof BADGE_KEYS)[number], isNew: boolean) => ({ key, earned_at: '2026-12-25', new: isNew });
  it('shows nothing when everything was seen', () => {
    expect(nextCelebration(base)).toBeNull();
    expect(nextCelebration(null)).toBeNull();
    expect(nextCelebration({ ...base, badges: [badge('verified', false)] })).toBeNull();
  });
  it('welcomes a creator to their first level with the badges they already hold, in one go', () => {
    expect(nextCelebration({ ...base, celebrated_level: 0, badges: [badge('verified', true)] })).toEqual({ kind: 'welcome', level: 2, badges: ['verified'] });
  });
  it('celebrates a level before a badge', () => {
    const both = { ...base, level: 3, badges: [badge('everywhere', true)] };
    expect(nextCelebration(both)).toEqual({ kind: 'level', level: 3, badges: [] });
    expect(nextCelebration({ ...both, celebrated_level: 3 })).toEqual({ kind: 'badge', badges: ['everywhere'] });
  });
  it('does not celebrate falling, or climbing back', () => {
    expect(nextCelebration({ ...base, level: 1, celebrated_level: 3 })).toBeNull();
    expect(nextCelebration({ ...base, level: 3, celebrated_level: 3 })).toBeNull();
  });
  it('waits until an account is proven', () => {
    expect(nextCelebration({ ...base, level: null, celebrated_level: 0, badges: [badge('portfolio_pro', true)] })).toBeNull();
  });
});

describe('stars', () => {
  it('always say why', () => {
    expect(starReason({ action: 'reply', detail: { brand: 'boAt', minutes: 12 } })).toBe('Replied to boAt');
    expect(starReason({ action: 'verify', detail: { platform: 'twitter' } })).toBe('Verified your X');
    expect(starReason({ action: 'rated', detail: { brand: 'Nykaa', rating: 5 } })).toBe('Nykaa rated you 5 out of 5');
    expect(starReason({ action: 'rated', detail: {} })).toBe('Rated by a brand');
  });
  it('lists all six ways and what is left of each', () => {
    const rows = earnRows(base);
    expect(rows).toHaveLength(6);
    expect(rows.filter((r) => r.done).map((r) => r.title)).toEqual(['Open the app', 'Verify your Instagram']);
    expect(rows.find((r) => r.action === 'portfolio')!.status).toBe('0 of 5 added');
  });
});

describe('starStreak', () => {
  const week = (marks: string) => [...marks].map((m, i) => ({ day: `2026-12-${19 + i}`, opened: m === 'x' }));
  it('counts back from today and stops at the first missed day', () => {
    expect(starStreak(week('xx-xxxx'))).toBe(4);
    expect(starStreak(week('xxxxxxx'))).toBe(7);
    expect(starStreak(week('------x'))).toBe(1);
  });
  it('keeps yesterday\'s streak until today\'s star arrives', () => {
    expect(starStreak(week('---xxx-'))).toBe(3);
    expect(starStreak(week('--xxx--'))).toBe(0);
    expect(starStreak([])).toBe(0);
  });
});
