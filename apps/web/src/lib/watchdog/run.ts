import type { SupabaseClient } from '@supabase/supabase-js';
import { logger } from '../logger';
import { raiseAlert, type Alert } from './alert';
import { createTtlCache } from '../ttl-cache';
import { checkCredit, type Credit, type CreditHistory } from './apify-credit';
import { judge, type Database, type Job, type Memory, type Settings, type Signals } from './judge';
import { readMemory } from './memory';
import { tellProblems, type Told } from './problem-cards';
import { notWatching, runSentryWatch, type WatchState } from './sentry-watch';

const CREDIT_EVERY_MS = 60 * 60_000;
/** PostgREST and Postgres for "there is no such function". */
const NO_FUNCTION = new Set(['PGRST202', '42883']);

/**
 * Jobs, size and memory change slowly, so they are read every five minutes, not
 * every minute. Only a good answer is kept: a failed read is tried again on the
 * next pass. Kept per copy of the app, like the alerts judged from it.
 */
const SLOW_MS = 5 * 60_000;
const slowReads = createTtlCache<unknown>({ ttlMs: SLOW_MS, max: 3 });
let lastMemory: Memory | null = null;

/** Tests. */
export const forgetSlowReads = () => {
  slowReads.clear();
  lastMemory = null;
};

async function readSlowly<T>(sb: SupabaseClient, fn: string): Promise<{ data: T | null; error: { code: string; message: string } | null }> {
  try {
    const data = await slowReads.get(fn, async () => {
      const { data, error } = await sb.rpc(fn);
      if (error) throw error;
      return data;
    });
    return { data: data as T, error: null };
  } catch (err) {
    const e = err as { code?: string; message?: string };
    return { data: null, error: { code: e?.code ?? '', message: e?.message ?? String(err) } };
  }
}

let toldJobsMissing = false;
let toldDatabaseMissing = false;

interface State extends Settings {
  login_failures: number;
  credit_checked_at: string | null;
  credit_history: CreditHistory;
  credit_last: { key: Credit['key']; days_left: number | null }[] | null;
  sentry_watch: WatchState | null;
  /** Absent before migration 268: without a memory the same card would go out every minute. */
  problems_told?: Told;
}

/** Login goes from the phone straight to Supabase, so our own server never sees it fail. */
async function loginAnswers(): Promise<boolean> {
  try {
    const res = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/health`, {
      headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '' },
      signal: AbortSignal.timeout(10_000),
      cache: 'no-store',
    });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * One pass. `[watchdog] ok` means every check was read, not that all is well:
 * Azure raises an alert when that line stops, so it must never be written after
 * a check that could not be made.
 */
export async function runWatchdog(sb: SupabaseClient): Promise<{ ran: boolean; alerts: Alert[] }> {
  const { data: claimed, error: claimError } = await sb.rpc('watchdog_claim');
  if (claimError) throw claimError;
  const state = (claimed as State[] | null)?.[0];
  // Another copy of the app has this minute.
  if (!state) return { ran: false, alerts: [] };

  const { data: signals, error: signalsError } = await sb.rpc('watchdog_signals');
  if (signalsError) throw signalsError;

  const loginFailures = (await loginAnswers()) ? 0 : state.login_failures + 1;
  const save: Record<string, unknown> = { login_failures: loginFailures };

  let complete = true;
  let credit: Credit[] | null =
    state.credit_last?.map((c) => ({ key: c.key, daysLeft: c.days_left ?? Infinity })) ?? null;
  const now = Date.now();
  if (!state.credit_checked_at || now - Date.parse(state.credit_checked_at) >= CREDIT_EVERY_MS) {
    try {
      const fresh = await checkCredit(state.credit_history ?? {}, now);
      credit = fresh.credit;
      save.credit_checked_at = new Date(now).toISOString();
      save.credit_history = fresh.history;
      // JSON has no Infinity.
      save.credit_last = credit.map((c) => ({ key: c.key, days_left: Number.isFinite(c.daysLeft) ? c.daysLeft : null }));
    } catch (err) {
      complete = false;
      logger.warn('[watchdog] could not read the Apify credit', { reason: err instanceof Error ? err.message : 'unknown' });
    }
  }

  // job_health() arrives with the scheduled-jobs migration. Until then say so
  // once, and never let its absence read as jobs that are fine.
  let jobs: Job[] | null = null;
  let jobsChecked: 'checked' | 'not_available' = 'not_available';
  const { data: jobRows, error: jobsError } = await readSlowly<Job[]>(sb, 'job_health');
  if (!jobsError) {
    jobs = jobRows ?? [];
    jobsChecked = 'checked';
  } else if (NO_FUNCTION.has(jobsError.code)) {
    if (!toldJobsMissing) logger.warn('[watchdog] the scheduled job check is not available here');
    toldJobsMissing = true;
  } else {
    complete = false;
    logger.warn('[watchdog] could not read the scheduled jobs', { reason: jobsError.message });
  }

  let database: Database | null = null;
  const { data: health, error: healthError } = await readSlowly<Database>(sb, 'database_health');
  if (!healthError) {
    database = health;
  } else if (NO_FUNCTION.has(healthError.code)) {
    if (!toldDatabaseMissing) logger.warn('[watchdog] the database size check is not available here');
    toldDatabaseMissing = true;
  } else {
    complete = false;
    logger.warn('[watchdog] could not read the database size', { reason: healthError.message });
  }

  // From Supabase's own metrics page, not the database. It being unreadable says
  // nothing about our checks, so the pass still counts; the last answer stands.
  try {
    lastMemory = (await slowReads.get('memory', readMemory)) as Memory;
  } catch (err) {
    logger.warn('[watchdog] could not read the database memory', { reason: err instanceof Error ? err.message : 'unknown' });
  }

  const watch = state.sentry_watch ?? {};
  const sentryFailures = notWatching() ? 0 : (watch.failures ?? 0);
  const alerts = judge(signals as Signals, state, loginFailures, credit, jobs, sentryFailures, database, lastMemory);
  alerts.forEach(raiseAlert);

  const { error: saveError } = await sb.from('watchdog_state').update(save).eq('id', true);
  if (saveError) throw saveError;

  if (complete) logger.info('[watchdog] ok', { alerts: alerts.length, jobs: jobsChecked });

  // On its own: a card that fails must not make the check look stopped.
  if (state.problems_told) {
    try {
      const told = await tellProblems(state.problems_told, alerts, complete);
      if (JSON.stringify(told) !== JSON.stringify(state.problems_told)) {
        const { error } = await sb.from('watchdog_state').update({ problems_told: told }).eq('id', true);
        if (error) throw error;
      }
    } catch (err) {
      logger.warn('[watchdog] the problem cards failed', { reason: err instanceof Error ? err.message : 'unknown' });
    }
  }

  // Last, and on its own: telling people about bugs is not a health check, and
  // Sentry being down must not make the watchdog look stopped.
  try {
    await runSentryWatch(sb, watch);
  } catch (err) {
    logger.warn('[watchdog] the Sentry watch failed', { reason: err instanceof Error ? err.message : 'unknown' });
  }
  return { ran: true, alerts };
}
