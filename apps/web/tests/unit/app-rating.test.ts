import { describe, expect, it } from 'vitest';
import { INITIAL_APP_RATING_STATE, RATING_GAPS, parseAppRatingState, shouldAskForRating, withRatingDay } from '@influnet/core';

const NOW = Date.parse('2026-12-26T07:00:00Z');
const DAY = 86_400_000;
const ready = { ...INITIAL_APP_RATING_STATE, days: 3, lastDay: '2026-12-26' };

describe('asking for an app rating', () => {
  it('waits for a second day of use', () => {
    let s = INITIAL_APP_RATING_STATE;
    for (const day of ['2026-12-25', '2026-12-25']) s = withRatingDay(s, day);
    expect([s.days, shouldAskForRating(s, NOW)]).toEqual([1, false]);
    expect(shouldAskForRating(withRatingDay(s, '2026-12-26'), NOW)).toBe(true);
  });

  it('asks again after longer and longer gaps, then stops', () => {
    RATING_GAPS.forEach((days, i) => {
      const s = { ...ready, asked: i + 1 };
      expect(shouldAskForRating({ ...s, lastAskedAt: NOW - days * DAY + 1 }, NOW)).toBe(false);
      expect(shouldAskForRating({ ...s, lastAskedAt: NOW - days * DAY }, NOW)).toBe(true);
    });
    expect(shouldAskForRating({ ...ready, asked: RATING_GAPS.length + 1, lastAskedAt: NOW - 900 * DAY }, NOW)).toBe(false);
  });

  it('asks sooner after something good, once', () => {
    const first = { ...INITIAL_APP_RATING_STATE, days: 1, goodAt: NOW - DAY / 2 };
    expect(shouldAskForRating(first, NOW)).toBe(true);
    const later = { ...ready, asked: 3, lastAskedAt: NOW - 4 * DAY };
    expect(shouldAskForRating(later, NOW)).toBe(false);
    expect(shouldAskForRating({ ...later, goodAt: NOW - DAY / 2 }, NOW)).toBe(true);
    expect(shouldAskForRating({ ...later, goodAt: NOW - 2 * DAY }, NOW)).toBe(false);
    expect(shouldAskForRating({ ...later, lastAskedAt: NOW - DAY / 4, goodAt: NOW - DAY / 2 }, NOW)).toBe(false);
  });

  it('never asks someone who went to the store', () => {
    expect(shouldAskForRating({ ...ready, done: true, goodAt: NOW }, NOW)).toBe(false);
  });

  it('survives a missing or broken saved value', () => {
    for (const raw of [null, '', '{', 'null', '{"days":"x"}']) expect(parseAppRatingState(raw)).toEqual(INITIAL_APP_RATING_STATE);
    expect(parseAppRatingState(JSON.stringify(ready))).toEqual(ready);
  });
});
