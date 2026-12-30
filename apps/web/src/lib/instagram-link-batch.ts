// The paid half of the link checks: a few creators at a time, never ahead of
// signups. What an answer leads to is decided in the database (see lib/instagram-link.ts).
//
// Every rule that guards money, in order:
//   1. live servers only, main Apify key only, vendor switch on;
//   2. the database sets the money aside under the daily cap, one batch at a time;
//   3. Apify must say how much credit is left, and enough must remain for signups;
//   4. Apify is given the same ceiling for the run (maxTotalChargeUsd);
//   5. its own circuit breaker, so a failing batch cannot block a signup.
// A run is started and left; a later call collects it.

import type { SupabaseClient } from '@supabase/supabase-js';
import { mapApifyProfile } from './apify-instagram';
import { withBreaker } from './circuit-breaker';
import { vendorEnabled } from './feature-flags';
import { expectationFor, judgeLink, recordLinkAnswer, type LinkAnswer } from './instagram-link';
import { logger } from './logger';
import { captureException } from './observability';
import { serviceRoleClient } from './service-client';

const ACTOR = 'apify~instagram-profile-scraper';
const APIFY_BASE = 'https://api.apify.com/v2';
const TIMEOUT_MS = 20_000;
const DAY_MS = 86_400_000;
/** A batch this small cannot show a fault by its share of "missing". */
export const FAULT_MIN_BATCH = 10;
export const FAULT_SHARE = 0.2;
/** Days of counted signup reads needed before paying for anything. */
export const HISTORY_DAYS = 7;

export type SkipReason =
  | 'not_live' | 'no_key' | 'vendor_off' | 'not_enough_history' | 'daily_cap'
  | 'credit_unreadable' | 'credit_kept_for_signups' | 'start_failed';

export interface LinkRunResult {
  collected: number;
  started: number;
  skipped?: SkipReason;
}

interface Settings {
  mode: string;
  paid_on: boolean;
  price_usd: number | string;
  reserve_pct: number;
  batch_size: number;
  halted_at: string | null;
}

interface Member {
  user_id: string;
  handle: string;
}

interface Run {
  id: number;
  created_at: string;
  status: 'reserved' | 'running';
  apify_run_id: string | null;
  dataset_id: string | null;
  members: Member[];
}

/** An answer from Apify that is not a 2xx: the request was refused, not lost. */
class ApifyRefused extends Error {}

async function apify<T>(token: string, path: string, init: RequestInit = {}): Promise<T> {
  return withBreaker('apify_recheck', async () => {
    const res = await fetch(`${APIFY_BASE}${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      cache: 'no-store',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) throw new ApifyRefused(`Apify returned ${res.status}`);
    return (await res.json()) as T;
  });
}

const live = () => ['staging', 'production'].includes(process.env.APP_ENV ?? '');
const istDay = (at: number) => new Date(at + 5.5 * 3600_000).toISOString().slice(0, 10);
const handleOf = (item: any): string => {
  const raw = typeof item?.username === 'string' && item.username
    ? item.username
    : String(item?.inputUrl ?? item?.url ?? '').split('?')[0].split('/').filter(Boolean).pop() ?? '';
  return raw.replace(/^@/, '').toLowerCase();
};

async function finish(db: SupabaseClient, run: number, status: 'done' | 'failed' | 'released', actualUsd: number | null, note: string | null) {
  const { error } = await db.rpc('instagram_link_finish', { p_run: run, p_status: status, p_actual_usd: actualUsd, p_note: note });
  if (error) throw new Error(error.message);
}

/** Write down why nothing was started, for the console. */
async function note(db: SupabaseClient, values: Record<string, unknown>) {
  const { error } = await db.from('instagram_link_settings').update(values).eq('id', true);
  if (error) logger.warn('[instagram-link] could not note the run', { err: error.message });
}

/** Collect one finished run. Returns how many answers were written. */
async function collect(db: SupabaseClient, token: string, run: Run, price: number): Promise<number> {
  const age = Date.now() - Date.parse(run.created_at);
  if (run.status === 'reserved' || !run.apify_run_id) {
    // Another server may be starting it right now. After that, assume it was paid for.
    if (age > 10 * 60_000) await finish(db, run.id, 'failed', null, 'never confirmed as started');
    return 0;
  }

  const { data: info } = await apify<{ data: { status: string; defaultDatasetId?: string } }>(token, `/actor-runs/${encodeURIComponent(run.apify_run_id)}`);
  if (['READY', 'RUNNING', 'TIMING-OUT', 'ABORTING'].includes(info.status)) {
    if (age > 2 * 3600_000) await finish(db, run.id, 'failed', null, `still ${info.status} after two hours`);
    return 0;
  }
  const dataset = run.dataset_id ?? info.defaultDatasetId;
  if (!dataset) {
    await finish(db, run.id, 'failed', null, `${info.status} with no results`);
    return 0;
  }
  const items = await apify<any[]>(token, `/datasets/${encodeURIComponent(dataset)}/items?clean=true&format=json`);

  // Only one server may write these answers down.
  const stale = new Date(Date.now() - 10 * 60_000).toISOString();
  const { data: mine, error } = await db.from('instagram_link_runs')
    .update({ finished_at: new Date().toISOString() })
    .eq('id', run.id).or(`finished_at.is.null,finished_at.lt.${stale}`).select('id');
  if (error) throw new Error(error.message);
  if (!mine?.length) return 0;

  const byHandle = new Map((Array.isArray(items) ? items : []).map((i) => [handleOf(i), i]));
  const answers: { member: Member; answer: LinkAnswer; cost: number }[] = [];
  for (const member of run.members) {
    const expected = await expectationFor(db, member.user_id);
    if (!expected) continue;
    const item = byHandle.get(member.handle);
    const profile = item && !item.error && (item.username != null || item.id != null) ? mapApifyProfile(item) : null;
    let answer = judgeLink(profile, expected);
    if (!item && info.status !== 'SUCCEEDED') answer = { result: 'unknown', reason: 'provider_error', instagramId: null };
    answers.push({ member, answer, cost: item ? price : 0 });
  }

  // Many links gone at once is far more likely to be the provider than the people.
  const gone = answers.filter((a) => a.answer.result === 'missing' && a.answer.reason !== 'bio_text_only').length;
  const fault = run.members.length >= FAULT_MIN_BATCH && gone > run.members.length * FAULT_SHARE;

  for (const { member, answer, cost } of answers) {
    await recordLinkAnswer(db, member.user_id,
      fault && answer.result === 'missing' ? { result: 'unknown', reason: 'batch_fault', instagramId: null } : answer,
      { source: 'batch', caller: 'batch', provider: 'apify', runId: run.id, costUsd: cost });
  }
  await finish(db, run.id, info.status === 'SUCCEEDED' ? 'done' : 'failed', byHandle.size * price,
    fault ? `${gone} of ${run.members.length} looked missing` : info.status);

  if (fault) {
    const reason = `Batch ${run.id}: ${gone} of ${run.members.length} looked missing. Their answers were ignored.`;
    await note(db, { halted_at: new Date().toISOString(), halted_reason: reason });
    logger.error('[instagram-link] paid checks stopped', { run: run.id, gone, of: run.members.length });
    captureException(new Error('Instagram link checks stopped: batch looked wrong'), { extra: { reason } });
  }
  return answers.length;
}

/**
 * The credit that must stay for signups: the larger of a share of the monthly
 * limit and what signups are likely to use before the month ends.
 */
export function creditToKeep(input: {
  limitUsd: number;
  usedUsd: number;
  reservePct: number;
  appLast7DaysUsd: number;
  recheckThisCycleUsd: number;
  daysElapsed: number;
  daysLeft: number;
}): number {
  const perDay = Math.max(
    input.appLast7DaysUsd / HISTORY_DAYS,
    Math.max(input.usedUsd - input.recheckThisCycleUsd, 0) / Math.max(input.daysElapsed, 1),
  );
  return Math.max((input.limitUsd * input.reservePct) / 100, perDay * Math.max(input.daysLeft, 0));
}

/** Spend we have counted ourselves, or null when there is not a week of it yet. */
async function countedSpend(db: SupabaseClient, cycleStart: string | null) {
  const weekAgo = istDay(Date.now() - HISTORY_DAYS * DAY_MS);
  const today = istDay(Date.now());
  const { data: first, error: e1 } = await db.from('instagram_lookup_spend')
    .select('day').eq('purpose', 'app').order('day').limit(1);
  if (e1) throw new Error(e1.message);
  if (!first?.length || first[0].day > weekAgo) return null;

  const from = cycleStart && cycleStart < weekAgo ? cycleStart : weekAgo;
  const { data: rows, error: e2 } = await db.from('instagram_lookup_spend')
    .select('day, purpose, est_usd').gte('day', from).limit(1000);
  if (e2) throw new Error(e2.message);
  const sum = (purpose: string, since: string, before?: string) => (rows ?? [])
    .filter((r) => r.purpose === purpose && r.day >= since && (!before || r.day < before))
    .reduce((total, r) => total + Number(r.est_usd), 0);
  return {
    appLast7DaysUsd: sum('app', weekAgo, today),
    recheckThisCycleUsd: sum('recheck', cycleStart ?? weekAgo),
  };
}

/** Claim, check the credit, start. Returns how many creators are being looked up. */
async function start(db: SupabaseClient, token: string, settings: Settings): Promise<Pick<LinkRunResult, 'started' | 'skipped'>> {
  const skip = async (skipped: SkipReason, extra: Record<string, unknown> = {}) => {
    await note(db, { last_skip_at: new Date().toISOString(), last_skip_reason: skipped, ...extra });
    return { started: 0, skipped };
  };

  if (!(await countedSpend(db, null))) return skip('not_enough_history');

  const { data: claim, error } = await db.rpc('instagram_link_claim', { p_limit: settings.batch_size });
  if (error) throw new Error(error.message);
  if (!claim) return { started: 0 };
  if (claim.skip) return skip(claim.skip as SkipReason);
  const { run_id: runId, members, reserved_usd: reserved } = claim as { run_id: number; members: Member[]; reserved_usd: number | string };
  const cost = Number(reserved);

  let kept: number;
  let left: number;
  try {
    const { data } = await apify<{ data: any }>(token, '/users/me/limits');
    const limitUsd = Number(data?.limits?.maxMonthlyUsageUsd);
    const usedUsd = Number(data?.current?.monthlyUsageUsd);
    const startAt = Date.parse(data?.monthlyUsageCycle?.startAt);
    const endAt = Date.parse(data?.monthlyUsageCycle?.endAt);
    if (![limitUsd, usedUsd, startAt, endAt].every(Number.isFinite)) throw new Error('Unexpected limits answer');
    const counted = await countedSpend(db, istDay(startAt));
    if (!counted) throw new Error('Not enough counted spend');
    kept = creditToKeep({
      ...counted,
      limitUsd,
      usedUsd,
      reservePct: settings.reserve_pct,
      daysElapsed: (Date.now() - startAt) / DAY_MS,
      daysLeft: Math.ceil((endAt - Date.now()) / DAY_MS),
    });
    left = limitUsd - usedUsd;
  } catch (err) {
    logger.warn('[instagram-link] could not read the Apify limits', { err: err instanceof Error ? err.message : String(err) });
    await finish(db, runId, 'released', null, 'credit unreadable');
    return skip('credit_unreadable');
  }

  const credit = { credit_left_usd: left, credit_kept_usd: kept, credit_at: new Date().toISOString() };
  if (left - cost < kept) {
    await finish(db, runId, 'released', null, 'credit kept for signups');
    return skip('credit_kept_for_signups', credit);
  }

  let started: { data: { id: string; defaultDatasetId: string } };
  try {
    const query = new URLSearchParams({ maxTotalChargeUsd: cost.toFixed(4), maxItems: String(members.length) });
    started = await apify(token, `/acts/${ACTOR}/runs?${query}`, {
      method: 'POST',
      body: JSON.stringify({ usernames: members.map((m) => m.handle), resultsLimit: 1 }),
    });
  } catch (err) {
    // Refused means nothing ran. A lost answer may mean it did, so it counts as spent.
    const refused = err instanceof ApifyRefused;
    await finish(db, runId, refused ? 'released' : 'failed', null, 'could not start');
    captureException(err, { tags: { vendor: 'apify', feature: 'instagram_link' } });
    return skip('start_failed', credit);
  }

  const { error: saveError } = await db.from('instagram_link_runs')
    .update({ status: 'running', apify_run_id: started.data.id, dataset_id: started.data.defaultDatasetId })
    .eq('id', runId);
  if (saveError) throw new Error(saveError.message);
  await note(db, { last_skip_at: null, last_skip_reason: null, ...credit });
  return { started: members.length };
}

/** One pass of the timer: collect what has finished, then start at most one batch. */
export async function runLinkChecks(): Promise<LinkRunResult> {
  const result: LinkRunResult = { collected: 0, started: 0 };
  const db = serviceRoleClient();
  if (!db) throw new Error('Service role key is not configured');

  const { data: settings, error } = await db.from('instagram_link_settings')
    .select('mode, paid_on, price_usd, reserve_pct, batch_size, halted_at').maybeSingle();
  if (error) throw new Error(error.message);
  if (!settings) return result;
  const s = settings as Settings;

  const { data: open, error: openError } = await db.from('instagram_link_runs')
    .select('id, created_at, status, apify_run_id, dataset_id, members').in('status', ['reserved', 'running']).order('id');
  if (openError) throw new Error(openError.message);
  const wanted = s.mode !== 'off' && s.paid_on && !s.halted_at;
  if (!open?.length && !wanted) return result;

  const stop = (skipped: SkipReason) => ({ ...result, skipped });
  if (!live()) return stop('not_live');
  // The backup key is kept for signups.
  const token = process.env.APIFY_TOKEN?.trim();
  if (!token) return stop('no_key');

  for (const run of (open ?? []) as Run[]) {
    try {
      result.collected += await collect(db, token, run, Number(s.price_usd));
    } catch (err) {
      // Try again next time, but never let one unreadable run block the rest for good.
      if (Date.now() - Date.parse(run.created_at) <= 2 * 3600_000) throw err;
      captureException(err, { tags: { vendor: 'apify', feature: 'instagram_link' } });
      await finish(db, run.id, 'failed', null, 'could not be collected');
    }
  }

  // Collecting may have just stopped paid checks; claim() looks again.
  if (!wanted) return result;
  if (!vendorEnabled('vendor_apify')) return stop('vendor_off');
  return { ...result, ...(await start(db, token, s)) };
}
