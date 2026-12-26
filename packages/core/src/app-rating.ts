/**
 * When to ask someone to rate the app, and where that happens.
 *
 * Asked only after the app has been used on three different days, at most three
 * times, two months apart, and never again once they have gone to the store.
 * We never ask "do you like it?" first: both stores forbid sending only happy
 * people to the rating page.
 */
export const APP_STORE_REVIEW_URL = 'https://apps.apple.com/app/id6793490788?action=write-review';
export const PLAY_STORE_URL = 'https://play.google.com/store/apps/details?id=com.influnet.app';

export interface AppRatingState {
  /** Different days the app was opened. */
  days: number;
  lastDay: string | null;
  asked: number;
  lastAskedAt: number | null;
  /** They went to the store. */
  done: boolean;
}

export const INITIAL_APP_RATING_STATE: AppRatingState = { days: 0, lastDay: null, asked: 0, lastAskedAt: null, done: false };

export const RATING_MIN_DAYS = 3;
export const RATING_MAX_ASKS = 3;
export const RATING_REASK_AFTER_DAYS = 60;

export function withRatingDay(s: AppRatingState, day: string): AppRatingState {
  return s.lastDay === day ? s : { ...s, days: s.days + 1, lastDay: day };
}

export function shouldAskForRating(s: AppRatingState, now: number): boolean {
  if (s.done || s.days < RATING_MIN_DAYS || s.asked >= RATING_MAX_ASKS) return false;
  return s.lastAskedAt === null || now - s.lastAskedAt >= RATING_REASK_AFTER_DAYS * 86_400_000;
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
      done: v?.done === true,
    };
  } catch {
    return INITIAL_APP_RATING_STATE;
  }
}
