/**
 * Home's counts, worked out inside the database (get_home_rollup, migration 214).
 *
 * They used to be made by downloading one row per profile view and per request
 * and counting here. PostgREST stops at 1000 rows, so a popular creator's
 * numbers would have frozen there.
 */
export interface HomeRollup {
  views_current: number;
  views_prior: number;
  views_daily: number[];
  business_viewers: number;
  requests_received: number;
  requests_accepted: number;
  requests_pending: number;
  requests_daily: number[];
  proposals_mine: number;
  proposals_theirs: number;
}

/** Null means "could not be read", which Home shows differently from zero. */
export async function getHomeRollup(supabase: any): Promise<HomeRollup | null> {
  const { data, error } = await supabase.rpc('get_home_rollup');
  return error || !data ? null : (data as HomeRollup);
}

const DAY_MS = 86_400_000;
const IST_OFFSET_MS = 5.5 * 3_600_000;
const istDay = (ms: number) => Math.floor((ms + IST_OFFSET_MS) / DAY_MS);

/**
 * Daily counts over the last `days` days, oldest first: the series behind a
 * sparkline, for timestamps already in hand.
 *
 * Buckets are IST calendar days, matching the series the database returns, so
 * every sparkline on Home puts the same day in the same column. Anything
 * outside the window is dropped, not clamped into the end bucket.
 */
export function dailySeries(
  timestamps: (string | null | undefined)[],
  days: number,
  now: number = Date.now(),
): number[] {
  const buckets = new Array<number>(days).fill(0);
  const today = istDay(now);
  for (const ts of timestamps) {
    const parsed = ts ? Date.parse(ts) : NaN;
    if (Number.isNaN(parsed)) continue;
    const back = today - istDay(parsed);
    if (back >= 0 && back < days) buckets[days - 1 - back]! += 1;
  }
  return buckets;
}
