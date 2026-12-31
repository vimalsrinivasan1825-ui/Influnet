import { APP_STORE_URL } from './store-update';

/**
 * When to ask someone to rate the app, and where that happens.
 *
 * Asked from the second day of use, then after longer and longer gaps, and never
 * again once they have gone to the store. Something good (a new level, a badge)
 * brings the next ask forward. We never ask "do you like it?" first, and never
 * give anything for a rating: both stores forbid it.
 */
export const APP_STORE_REVIEW_URL = `${APP_STORE_URL}?action=write-review`;
export const PLAY_STORE_URL = 'https://play.google.com/store/apps/details?id=com.influnet.app';

export interface AppRatingState {
  /** Different days the app was opened. */
  days: number;
  lastDay: string | null;
  asked: number;
  lastAskedAt: number | null;
  /** When something good last happened to them here. */
  goodAt: number | null;
  /** They went to the store. We cannot see whether they rated, so we take their word. */
  done: boolean;
}

export const INITIAL_APP_RATING_STATE: AppRatingState = { days: 0, lastDay: null, asked: 0, lastAskedAt: null, goodAt: null, done: false };

export const RATING_MIN_DAYS = 2;
/** Days to wait after each "Not now". After the last one we stop. */
export const RATING_GAPS = [5, 10, 20, 30, 45, 60];
/** Right after something good, this is enough. */
export const RATING_GOOD_GAP_DAYS = 3;
const DAY_MS = 86_400_000;

export function withRatingDay(s: AppRatingState, day: string): AppRatingState {
  return s.lastDay === day ? s : { ...s, days: s.days + 1, lastDay: day };
}

export function shouldAskForRating(s: AppRatingState, now: number): boolean {
  if (s.done || s.asked > RATING_GAPS.length) return false;
  const good = s.goodAt !== null && now - s.goodAt < DAY_MS && (s.lastAskedAt === null || s.goodAt > s.lastAskedAt);
  if (s.lastAskedAt === null) return good || s.days >= RATING_MIN_DAYS;
  return now - s.lastAskedAt >= (good ? RATING_GOOD_GAP_DAYS : RATING_GAPS[Math.max(0, s.asked - 1)]) * DAY_MS;
}

/** Anything odd in what was stored reads as "never asked". */
export function parseAppRatingState(raw: string | null | undefined): AppRatingState {
  try {
    const v = JSON.parse(raw ?? '') as Partial<AppRatingState> | null;
    const count = (n: unknown) => (typeof n === 'number' && n > 0 ? Math.floor(n) : 0);
    return {
      days: count(v?.days),
      lastDay: typeof v?.lastDay === 'string' ? v.lastDay : null,
      asked: count(v?.asked),
      lastAskedAt: typeof v?.lastAskedAt === 'number' ? v.lastAskedAt : null,
      goodAt: typeof v?.goodAt === 'number' ? v.goodAt : null,
      done: v?.done === true,
    };
  } catch {
    return INITIAL_APP_RATING_STATE;
  }
}
