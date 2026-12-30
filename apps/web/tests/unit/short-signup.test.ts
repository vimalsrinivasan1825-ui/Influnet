import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MIN_BIO, NICHES, SETUP, SETUP_KEYS, isSetupKey, nudgeText, verifyDeadline, setupStarReason } from '@influnet/core';

const ROOT = join(__dirname, '../../../..');
const sql = readFileSync(join(ROOT, 'supabase/migrations/245_short_signup_and_app_cards.sql'), 'utf8');
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8');

describe('short signup (migration 245)', () => {
  it('asks for the same things in SQL and in the app', () => {
    const body = sql.slice(sql.indexOf('FUNCTION public.creator_setup_items'), sql.indexOf('AS v(key, done, stars)'));
    const keys = [...body.matchAll(/^\s+\('([a-z]+)',/gm)].map((m) => m[1]).sort();
    expect(keys).toEqual([...SETUP_KEYS].sort());
    expect(body).toContain(`>= ${MIN_BIO}`);
    expect(NICHES.length).toBeGreaterThan(0);
  });

  it('names every item and its stars', () => {
    for (const k of SETUP_KEYS) {
      expect(setupStarReason(k)).toBe(SETUP[k].earned);
      expect(read('apps/mobile/app/setup/[item].tsx')).toContain(`key === '${k}'`.replace("key === 'photo'", 'pickPhoto'));
    }
    expect(isSetupKey('toString')).toBe(false);
    expect(setupStarReason('nope')).toBe('Filled in your profile');
  });

  it('only shows pictures the app holds, and links it can open', () => {
    const cards = [...sql.slice(sql.indexOf('INSERT INTO public.app_cards'), sql.indexOf('AS v(title, body')).matchAll(/'(\/dashboard[^']*)', '([a-z_]+)'/g)];
    expect(cards.length).toBe(10);
    const art = read('apps/mobile/lib/topic-art.ts');
    for (const [, link, picture] of cards) {
      expect(picture === 'badge' || art.includes(`${picture}:`), picture).toBe(true);
      expect(link).toMatch(/^\/dashboard\/(verification|settings|campaigns)/);
    }
  });

  it('keeps every function of the lock and the cards away from clients', () => {
    for (const fn of ['creator_setup_begin', 'instagram_locked', 'creator_setup_state', 'app_card_next', 'app_card_mark']) {
      expect(sql.slice(sql.lastIndexOf('FOREACH f IN ARRAY')).includes(`'${fn}(`), fn).toBe(true);
    }
  });

  it('has a reminder for each unfinished item, short enough for a phone', () => {
    for (const item of SETUP_KEYS) {
      for (let variant = 0; variant < 2; variant++) {
        const m = nudgeText('setup', variant, { item, count: 3, stars: 13 })!;
        expect(m.title.length).toBeLessThanOrEqual(45);
        expect(m.link).toBe(`/dashboard/settings?setup=${item}`);
      }
    }
  });
});

it('no other migration shares number 245', () => {
  expect(readdirSync(join(ROOT, 'supabase/migrations')).filter((f) => f.startsWith('245')).length).toBe(1);
});

it('says how long is left to verify, then that the account is flagged', () => {
  const d = { locked: true, handle: 'neha', stars: 10 };
  expect(nudgeText('verify', 0, { ...d, days_left: 3, flagged: false })!.title).toBe('3 days left to verify your Instagram');
  expect(nudgeText('verify', 0, { ...d, days_left: 0, flagged: false })!.title).toBe('Last day to verify your Instagram');
  const late = nudgeText('verify', 0, { ...d, days_left: 0, flagged: true })!;
  expect(late.title).toBe('Your account is flagged');
  expect(late.body).toContain('@neha');
  expect(nudgeText('verify', 0, { locked: true, stars: 10 })!.title).toBe('Brands cannot see you yet');
  expect(verifyDeadline({ locked: true, days_left: 1, flagged: false })).toBe('1 day left to verify');
  expect(verifyDeadline({ locked: false, days_left: null })).toBeNull();
});
