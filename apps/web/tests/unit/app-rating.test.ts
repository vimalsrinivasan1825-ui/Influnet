import { describe, expect, it } from 'vitest';
import { INITIAL_APP_RATING_STATE, parseAppRatingState, shouldAskForRating, withRatingDay } from '@influnet/core';

const NOW = Date.parse('2026-12-26T07:00:00Z');
const DAY = 86_400_000;
const ready = { ...INITIAL_APP_RATING_STATE, days: 3, lastDay: '2026-12-26' };

describe('asking for an app rating', () => {
  it('waits for three different days of use', () => {
    let s = INITIAL_APP_RATING_STATE;
    for (const day of ['2026-12-24', '2026-12-24', '2026-12-25']) s = withRatingDay(s, day);
    expect([s.days, shouldAskForRating(s, NOW)]).toEqual([2, false]);
    expect(shouldAskForRating(withRatingDay(s, '2026-12-26'), NOW)).toBe(true);
  });

  it('leaves two months between asks, stops after three, and never asks someone who went to the store', () => {
    expect(shouldAskForRating({ ...ready, asked: 1, lastAskedAt: NOW - 59 * DAY }, NOW)).toBe(false);
    expect(shouldAskForRating({ ...ready, asked: 1, lastAskedAt: NOW - 60 * DAY }, NOW)).toBe(true);
    expect(shouldAskForRating({ ...ready, asked: 3, lastAskedAt: NOW - 400 * DAY }, NOW)).toBe(false);
    expect(shouldAskForRating({ ...ready, done: true }, NOW)).toBe(false);
  });

  it('survives a missing or broken saved value', () => {
    for (const raw of [null, '', '{', 'null', '{"days":"x"}']) expect(parseAppRatingState(raw)).toEqual(INITIAL_APP_RATING_STATE);
    expect(parseAppRatingState(JSON.stringify(ready))).toEqual(ready);
  });
});
