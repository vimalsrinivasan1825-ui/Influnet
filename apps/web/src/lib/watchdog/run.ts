import type { SupabaseClient } from '@supabase/supabase-js';
import { logger } from '../logger';
import { raiseAlert, type Alert } from './alert';
import { checkCredit, type Credit, type CreditHistory } from './apify-credit';
import { judge, type Settings, type Signals } from './judge';

const CREDIT_EVERY_MS = 60 * 60_000;

interface State extends Settings {
  login_failures: number;
  credit_checked_at: string | null;
  credit_history: CreditHistory;
  credit_last: { key: Credit['key']; days_left: number | null }[] | null;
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

  const alerts = judge(signals as Signals, state, loginFailures, credit);
  alerts.forEach(raiseAlert);

  const { error: saveError } = await sb.from('watchdog_state').update(save).eq('id', true);
  if (saveError) throw saveError;

  if (complete) logger.info('[watchdog] ok', { alerts: alerts.length });
  return { ran: true, alerts };
}
