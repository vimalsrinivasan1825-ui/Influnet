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
  /** False while signed-out visitors were counted in one month and not the other. */
  views_comparable?: boolean;
  views_daily: number[];
  business_viewers: number;
  requests_received: number;
  requests_accepted: number;
  requests_pending: number;
  /** Absent before migration 226. */
  requests_on_hold?: number;
  requests_declined?: number;
  /** Waiting for an answer and never opened by the creator. */
  requests_unread?: number;
  requests_daily: number[];
  proposals_mine: number;
  proposals_theirs: number;
}

/** Null means "could not be read", which Home shows differently from zero. */
export async function getHomeRollup(supabase: any): Promise<HomeRollup | null> {
  const { data, error } = await supabase.rpc('get_home_rollup');
  return error || !data ? null : (data as HomeRollup);
}

/** One thing waiting on the caller, with enough to name it on Home. */
export interface Waiting {
  /** Opens the conversation for a proposal, the request itself for a request. */
  id: string;
  partner: string | null;
  partner_id: string | null;
  budget: number | null;
}
export interface HomeWaiting { proposals: Waiting[]; requests: Waiting[] }

/** How many Home can name. The counts above are the full totals. */
const NAMED = 2;

/**
 * Who is waiting, newest first. RLS already limits both tables to the caller's
 * own deals. Null means "could not be read": Home then shows the counts alone.
 */
export async function getHomeWaiting(supabase: any, userId: string): Promise<HomeWaiting | null> {
  const [proposals, requests] = await Promise.all([
    supabase
      .from('project_proposals')
      .select(`
        conversation_id, budget,
        proposer:profiles!project_proposals_proposed_by_fkey(id, name),
        request:collab_requests!inner(from_user_id, to_user_id)
      `)
      .eq('status', 'pending')
      .neq('proposed_by', userId)
      .or(`from_user_id.eq.${userId},to_user_id.eq.${userId}`, { referencedTable: 'request' })
      .order('created_at', { ascending: false })
      .limit(NAMED),
    supabase
      .from('collab_requests')
      .select('id, budget, sender:profiles!collab_requests_from_user_id_fkey(id, name)')
      .eq('to_user_id', userId)
      .eq('status', 'pending')
      .order('created_at', { ascending: false })
      .limit(NAMED),
  ]);
  if (proposals.error || requests.error) return null;
  const row = (id: string, who: any, budget: number | null): Waiting => ({
    id, partner: who?.name ?? null, partner_id: who?.id ?? null, budget: budget ?? null,
  });
  return {
    // Without a conversation there is nothing to open.
    proposals: (proposals.data ?? []).filter((p: any) => p.conversation_id).map((p: any) => row(p.conversation_id, p.proposer, p.budget)),
    requests: (requests.data ?? []).map((r: any) => row(r.id, r.sender, r.budget)),
  };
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
