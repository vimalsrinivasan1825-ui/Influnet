/**
 * What the every-minute check found, as cards a person can act on: one when a
 * problem starts, one when it is over. Azure also sends its own message for a
 * critical one, but that names only the rule, not what is wrong.
 *
 * Plain words and nothing about any person: the texts come from judge.ts.
 */
import { postTeamsCard, teamsChannelSet } from '../teams';
import type { Alert, Severity } from './alert';

/** Gone this long before it is called solved, so a flickering problem is one problem. */
const SOLVED_AFTER_MS = 10 * 60_000;

export type Told = Record<string, { severity: Severity; text: string; since: number; seen: number }>;

const FIRST_MOVE: Record<string, string> = {
  login_down: 'Look at status.supabase.com, then try to log in yourself.',
  phone_codes_refused: 'Check the balance at 2Factor.',
  phone_codes_not_arriving: 'Ask for a code on your own phone and see if it comes.',
  signups_stuck: 'Try to sign up on a test phone.',
  signups_stopped: 'Try to sign up on a test phone.',
  email_failing: 'Look at the Resend dashboard.',
  email_daily_limit: 'Raise the limit on Admin, Emails if the Resend plan allows it.',
  database_full: 'Move to a bigger Supabase plan now, or clear old data.',
  database_filling: 'Plan a bigger Supabase plan this week.',
  database_busy: 'Look at Supabase, Reports, Database.',
  database_memory_low: 'Look at Supabase, Reports, Database. If it stays low, choose a bigger size.',
  database_memory_out: 'If the app is stuck, restart the database in Supabase. Then choose a bigger size.',
  instagram_credit_out: 'Top up Apify or raise its spending limit.',
  instagram_credit_low: 'Nothing, if the spare account has credit: it takes over by itself.',
  sentry_watch_failing: 'The Sentry key may have been removed. Make a new one.',
};

/** Two steps of the same problem. Moving between them is not "solved". */
const FAMILY: Record<string, string> = {
  database_filling: 'database', database_full: 'database',
  database_memory_low: 'memory', database_memory_out: 'memory',
  instagram_credit_low: 'credit', instagram_credit_out: 'credit',
};
const familyOf = (name: string) => FAMILY[name] ?? name;

const text = (value: string, extra: object = {}) => ({ type: 'TextBlock', wrap: true, text: value, ...extra });
const place = () => (process.env.APP_ENV === 'dev' ? 'TEST SITE, not live · ' : '');

export function problemCard(alert: Pick<Alert, 'name' | 'severity' | 'text'>): object {
  const critical = alert.severity === 'critical';
  const move = alert.name.startsWith('job_') || alert.name === 'jobs_unknown'
    ? 'Open Admin, System health, Scheduled jobs.'
    : FIRST_MOVE[alert.name];
  return {
    type: 'AdaptiveCard', version: '1.4',
    body: [
      text(`${place()}${critical ? 'URGENT' : 'Warning'}`, { weight: 'Bolder', size: 'Medium', color: critical ? 'Attention' : 'Warning' }),
      text(alert.text, { weight: 'Bolder' }),
      ...(move ? [text(`What to do first: ${move}`, { isSubtle: true })] : []),
    ],
  };
}

export function solvedCard(problem: Told[string]): object {
  const minutes = Math.max(Math.round((problem.seen - problem.since) / 60_000), 1);
  const long = minutes < 90 ? `${minutes} min` : `${Math.round(minutes / 60)} hours`;
  return {
    type: 'AdaptiveCard', version: '1.4',
    body: [
      text(`${place()}Solved, after about ${long}`, { weight: 'Bolder', size: 'Medium', color: 'Good' }),
      text(`It was: ${problem.text}`),
    ],
  };
}

/**
 * Post what changed and return what is now told. A card Teams did not accept is
 * not marked, so the next minute tries again. `complete` is false when a check
 * could not be read: then a missing problem may still be there.
 */
export async function tellProblems(previous: Told, alerts: Alert[], complete: boolean, now = Date.now()): Promise<Told> {
  if (!teamsChannelSet('alerts')) return previous;
  const told: Told = { ...previous };
  for (const a of alerts) {
    if (told[a.name]) told[a.name] = { ...told[a.name], seen: now };
    else if (await postTeamsCard('alerts', problemCard(a))) told[a.name] = { severity: a.severity, text: a.text, since: now, seen: now };
  }
  if (!complete) return told;
  const current = new Set(alerts.map((a) => a.name));
  const families = new Set(alerts.map((a) => familyOf(a.name)));
  for (const [name, problem] of Object.entries(told)) {
    if (current.has(name)) continue;
    if (families.has(familyOf(name))) delete told[name];
    else if (now - problem.seen >= SOLVED_AFTER_MS && (await postTeamsCard('alerts', solvedCard(problem)))) delete told[name];
  }
  return told;
}
