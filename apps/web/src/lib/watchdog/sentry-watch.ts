/**
 * New bugs in the live app, as cards in the team's Teams alerts channel.
 *
 * Every ten minutes: read Sentry's open issues, and post one card for a bug that
 * is new, that came back after being fixed, or that is suddenly happening far
 * more. What has been told is kept in `watchdog_state.sentry_watch`, so a card
 * is not repeated while the same thing is still true of the bug.
 *
 * Needs SENTRY_API_TOKEN (read only, `event:read`), SENTRY_ORG, SENTRY_PROJECT
 * and TEAMS_ALERTS_WEBHOOK_URL, and runs on the live app only.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { fetchWithTimeout } from '../fetch-timeout';
import { logger } from '../logger';
import { mapSentryIssues, sentryApiBase, type SentryIssue } from '../observability-dashboard';
import { postTeamsCard, teamsChannelSet } from '../teams';

const EVERY_MS = 10 * 60_000;
const HOUR_MS = 60 * 60_000;
const PAGE = 100;
const CARDS_AN_HOUR = 5;
/** A spike: this many in an hour, and this many times the usual hour. */
const SPIKE_MIN = 20;
const SPIKE_TIMES = 5;
/** Sentry's names for where live errors come from: the website and server, and the store app. */
const LIVE_ENVIRONMENTS = ['staging', 'production'];
/** How long a state must be gone before the same card may be sent again. A new bug is new once. */
const FORGET_AFTER: Record<BugState, number> = { new: Infinity, regressed: HOUR_MS, spike: 24 * HOUR_MS };
const KEEP_BUGS = 1000;

/** In the order a card is chosen when several are true at once. */
const STATES = ['regressed', 'new', 'spike'] as const;
export type BugState = (typeof STATES)[number];

export interface Bug extends SentryIssue {
  substatus: string;
  /** The top of the stack: a source file, a built chunk or an injected script. */
  file: string;
  fn: string;
  /** Events per hour over the last day, oldest first. */
  hourly: number[];
}

export interface WatchState {
  checked_at?: string;
  /** Per bug: what has been told, and when it was last still true. */
  told?: Record<string, Partial<Record<BugState, number>>>;
  /** When each card of the last hour was sent. */
  sent?: number[];
  more_at?: number;
  /** Reads of Sentry that failed in a row. */
  failures?: number;
}

/** Why this copy of the app is not watching, or null when it is. */
export function notWatching(env: NodeJS.ProcessEnv = process.env): string | null {
  if (env.APP_ENV !== 'staging' && env.APP_ENV !== 'production') return 'not the live app';
  const missing = ['SENTRY_API_TOKEN', 'SENTRY_ORG', 'SENTRY_PROJECT'].filter((k) => !env[k]);
  if (!teamsChannelSet('alerts')) missing.push('TEAMS_ALERTS_WEBHOOK_URL');
  return missing.length ? `${missing.join(', ')} not set` : null;
}

/**
 * Errors thrown inside someone else's browser that we can do nothing about. They
 * never make a card. Keep this list short: anything here is invisible.
 */
export function isNoise(bug: Pick<Bug, 'title' | 'file'>): boolean {
  return (
    // Scripts the Instagram and Facebook in-app browsers inject into our pages.
    bug.file.startsWith('iabjs:') ||
    bug.title.includes('Java object is gone') ||
    // All a browser says when a script from another site fails.
    bug.title === 'Error: Script error.'
  );
}

/**
 * An error message can quote whatever a person typed, and a name in plain words
 * cannot be told apart from any other word. So a message is shown only when it
 * matches a wording that software wrote in full; everything else shows the kind
 * of error, and the message stays in Sentry.
 */
const FIXED_WORDINGS: [RegExp, (m: RegExpMatchArray) => string][] = [
  [/^(Payment webhook: [a-z -]+)$/, (m) => m[1]],
  [/^(Provider error: [a-z_]+)$/, (m) => m[1]],
  [/^([a-z]+ is temporarily unavailable \(circuit open\))$/, (m) => m[1]],
  [/^(Apify credit\/limit exhausted)\b/, (m) => m[1]],
  [/^(We couldn't check (?:Instagram|Facebook|YouTube|LinkedIn|Snapchat|X) just now)\./, (m) => m[1]],
  [/^(Razorpay order failed \(\d{3}\))/, (m) => m[1]],
  [/^(Cannot (?:read|set) properties of (?:undefined|null))\b/, (m) => m[1]],
  // Database and API codes: the code says enough and the words after it may quote values.
  [/^(PGRST\d{3}|[0-9]{2}[0-9A-Z]{3}|P\d{4}): /, (m) => `Database error ${m[1]}`],
  [
    /^(API \d{3} on \/api\/[a-z/-]+)/,
    // These three routes end in a username or a payment token.
    (m) => m[1].replace(/(\/api\/(?:creators|businesses|pay))\/.*/, '$1/…'),
  ],
];

export function headline(title: string): { text: string; hidden: boolean } {
  const [, kind, message] = title.match(/^([A-Za-z]*(?:Error|Exception)): ([\s\S]*)$/) ?? [];
  for (const [wording, show] of FIXED_WORDINGS) {
    const found = (message ?? '').match(wording);
    if (found) return { text: kind === 'Error' ? show(found) : `${kind}: ${show(found)}`, hidden: false };
  }
  return { text: kind ?? 'Error', hidden: true };
}

/** Where errors are caught and passed on: true of the report, useless as the place. */
const REPORTERS = ['lib/api.ts', 'lib/observability.ts', 'components/observability-provider.tsx'];
/** First parts of an address that are ours. Anything else is somebody's username. */
const SECTIONS = ['dashboard', 'login', 'signup', 'checkout', 'pay', 'legal', 'reset-password', 'delete-account', 'b', 'c', 'r', 'vf', 'office-pin'];

function pageOf(address: string): string | null {
  let path: string;
  try {
    path = new URL(address).pathname;
  } catch {
    return null;
  }
  const [first, second] = path.split('/').filter(Boolean);
  if (!first) return 'the home page';
  if (!SECTIONS.includes(first)) return 'a public profile page';
  // Only the dashboard's second part is always a section; elsewhere it can be a name or a token.
  return first === 'dashboard' && /^[a-z-]+$/.test(second ?? '') ? `page /dashboard/${second}` : `page /${first}`;
}

/** A source file or a page. Never free text from the error. */
export function whereOf(bug: Pick<Bug, 'file' | 'culprit'>): string {
  const built = bug.file.match(/apps_web_src_(.+?)_(tsx?)_/);
  const source = built
    ? `${built[1].replace(/_/g, '/')}.${built[2]}`
    : bug.file.match(/(?:^|\/)src\/([\w./()[\]-]+\.tsx?)$/)?.[1];
  if (source && !REPORTERS.includes(source)) return source;
  return pageOf(bug.culprit ?? '') ?? 'not recorded';
}

export function statesOf(bug: Bug): BugState[] {
  const recent = Math.max(0, ...bug.hourly.slice(-2));
  const before = bug.hourly.slice(0, -2);
  const usual = before.length ? before.reduce((a, b) => a + b, 0) / before.length : 0;
  // Sentry can call a bug escalating days after it last happened.
  const escalating = bug.substatus === 'escalating' && bug.hourly.some((n) => n > 0);
  const spiking = escalating || (recent >= SPIKE_MIN && recent >= SPIKE_TIMES * usual);
  return STATES.filter((s) => (s === 'spike' ? spiking : bug.substatus === s));
}

const SUBSTATUS_ORDER = ['regressed', 'escalating', 'new'];

/** The open issues of the live app. Throws when Sentry could not be read. */
export async function readLiveBugs(env: NodeJS.ProcessEnv = process.env): Promise<{ bugs: Bug[]; complete: boolean }> {
  const base = sentryApiBase(env.SENTRY_DSN, env.SENTRY_API_URL);
  const byId = new Map<string, Bug>();
  let unknown = 0;
  let complete = true;
  // One request each: Sentry refuses the whole request for an environment it has never heard of.
  for (const environment of LIVE_ENVIRONMENTS) {
    const query = new URLSearchParams({
      project: env.SENTRY_PROJECT!,
      environment,
      query: 'is:unresolved',
      statsPeriod: '14d',
      groupStatsPeriod: '24h',
      sort: 'date',
      limit: String(PAGE),
    });
    const res = await fetchWithTimeout(
      `${base}/api/0/organizations/${encodeURIComponent(env.SENTRY_ORG!)}/issues/?${query}`,
      { headers: { Authorization: `Bearer ${env.SENTRY_API_TOKEN}` }, timeoutMs: 12_000, cache: 'no-store' },
    );
    if (res.status === 404) {
      unknown += 1;
      continue;
    }
    if (!res.ok) throw new Error(`Sentry answered ${res.status}`);
    const rows = (await res.json()) as {
      substatus?: string;
      stats?: Record<string, [number, number][]>;
      metadata?: { filename?: string; function?: string };
    }[];
    if (rows.length >= PAGE) complete = false;
    mapSentryIssues(rows).forEach((issue, i) => {
      const found: Bug = {
        ...issue,
        substatus: rows[i].substatus ?? '',
        file: rows[i].metadata?.filename ?? '',
        fn: rows[i].metadata?.function ?? '',
        hourly: (rows[i].stats?.['24h'] ?? []).map(([, n]) => Number(n) || 0),
      };
      const other = byId.get(found.id);
      if (!other) return void byId.set(found.id, found);
      const rank = (s: string) => (SUBSTATUS_ORDER.indexOf(s) + 1 || 99);
      byId.set(found.id, {
        ...other,
        substatus: rank(found.substatus) < rank(other.substatus) ? found.substatus : other.substatus,
        count: Math.max(other.count, found.count),
        userCount: Math.max(other.userCount, found.userCount),
        hourly: other.hourly.length >= found.hourly.length
          ? other.hourly.map((n, h) => Math.max(n, found.hourly[h] ?? 0))
          : found.hourly,
      });
    });
  }
  if (unknown === LIVE_ENVIRONMENTS.length) {
    throw new Error('Sentry answered 404: check SENTRY_ORG and SENTRY_PROJECT, or nothing live has reached it yet');
  }
  return { bugs: [...byId.values()].filter((b) => !isNoise(b)), complete };
}

const HEADING: Record<BugState, string> = {
  new: 'New bug in the live app',
  regressed: 'A fixed bug is back',
  spike: 'A bug is suddenly happening much more',
};

const IST = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
});

const text = (value: string, extra: object = {}) => ({ type: 'TextBlock', wrap: true, text: value, ...extra });
const adaptive = (body: object[], actions: object[] = []) => ({ type: 'AdaptiveCard', version: '1.4', body, actions });

/** Only a link to Sentry itself goes on a card. */
function sentryLink(url: string | null): object[] {
  return url && /^https:\/\/([\w-]+\.)*sentry\.io\//.test(url)
    ? [{ type: 'Action.OpenUrl', title: 'Open in Sentry', url }]
    : [];
}

export function bugCard(state: BugState, bug: Bug): object {
  const seen = Date.parse(bug.firstSeen);
  const people = bug.userCount ? `, ${bug.userCount} ${bug.userCount === 1 ? 'person' : 'people'}` : '';
  const { text: what, hidden } = headline(bug.title);
  return adaptive(
    [
      text(HEADING[state], { weight: 'Bolder', size: 'Medium' }),
      text(hidden ? `${what} (open in Sentry for the message)` : what),
      {
        type: 'FactSet',
        facts: [
          { title: 'Happened', value: `${bug.count} ${bug.count === 1 ? 'time' : 'times'}${people}` },
          { title: 'Where', value: whereOf(bug) },
          { title: 'First seen', value: Number.isNaN(seen) ? 'not recorded' : `${IST.format(seen)} IST` },
        ],
      },
    ],
    sentryLink(bug.permalink),
  );
}

export function moreCard(count: number, org: string): object {
  return adaptive(
    [text(`And ${count} more new or returning ${count === 1 ? 'bug' : 'bugs'} in the live app`, { weight: 'Bolder' })],
    sentryLink(`https://${encodeURIComponent(org)}.sentry.io/issues/`),
  );
}

/** Drop what stopped being true long enough ago to be worth telling again. */
function remember(previous: NonNullable<WatchState['told']>, bugs: Bug[], complete: boolean, now: number) {
  const told: NonNullable<WatchState['told']> = {};
  const found = new Map(bugs.map((b) => [b.id, statesOf(b)]));
  for (const [id, states] of Object.entries(previous)) {
    const current = found.get(id);
    const kept: Partial<Record<BugState, number>> = {};
    for (const [state, at] of Object.entries(states) as [BugState, number][]) {
      if (current?.includes(state)) kept[state] = now;
      // A bug missing from a cut-off list may still be there.
      else if ((!current && !complete) || now - at < FORGET_AFTER[state]) kept[state] = at;
    }
    if (Object.keys(kept).length) told[id] = kept;
  }
  return told;
}

/** Post what has not been told, within the hourly limit, and return what is now told. */
export async function tell(
  previous: WatchState,
  { bugs, complete }: { bugs: Bug[]; complete: boolean },
  now: number,
  org: string,
): Promise<WatchState> {
  const first = !previous.told;
  const told = remember(previous.told ?? {}, bugs, complete, now);
  const mark = (bug: Bug) => {
    told[bug.id] = { ...told[bug.id], ...Object.fromEntries(statesOf(bug).map((s) => [s, now])) };
  };
  const sent = (previous.sent ?? []).filter((at) => now - at < HOUR_MS);
  let moreAt = previous.more_at;

  if (first) {
    // What was already open when watching began is not news.
    bugs.forEach(mark);
    logger.info('[watchdog] Sentry watch started', { alreadyOpen: bugs.length });
  } else {
    const waiting = bugs
      .map((bug) => ({ bug, state: statesOf(bug).find((s) => told[bug.id]?.[s] === undefined) }))
      .filter((w): w is { bug: Bug; state: BugState } => w.state !== undefined)
      .sort((a, b) => STATES.indexOf(a.state) - STATES.indexOf(b.state) || b.bug.count - a.bug.count);
    let next = 0;
    while (next < waiting.length && sent.length < CARDS_AN_HOUR) {
      const { bug, state } = waiting[next];
      // Teams is not answering: leave the rest untold and try in ten minutes.
      if (!(await postTeamsCard('alerts', bugCard(state, bug)))) break;
      mark(bug);
      sent.push(now);
      next += 1;
    }
    const rest = waiting.slice(next);
    const full = sent.length >= CARDS_AN_HOUR;
    if (full && rest.length && (!moreAt || now - moreAt >= HOUR_MS)) {
      if (await postTeamsCard('alerts', moreCard(rest.length, org))) {
        rest.forEach((w) => mark(w.bug));
        moreAt = now;
      }
    }
  }

  const newest = Object.entries(told)
    .sort(([, a], [, b]) => Math.max(...Object.values(b)) - Math.max(...Object.values(a)))
    .slice(0, KEEP_BUGS);
  return { ...previous, told: Object.fromEntries(newest), sent, more_at: moreAt, failures: 0 };
}

let toldWhyNot: string | null = null;

/** Called on every watchdog tick; does its work every ten minutes. */
export async function runSentryWatch(sb: SupabaseClient, previous: WatchState, now = Date.now()): Promise<void> {
  const why = notWatching();
  if (why) {
    if (why !== 'not the live app' && why !== toldWhyNot) {
      logger.warn(`[watchdog] Sentry bugs are not being watched: ${why}`);
      toldWhyNot = why;
    }
    return;
  }
  // A little early is on time: ticks drift by a few seconds.
  if (previous.checked_at && now - Date.parse(previous.checked_at) < EVERY_MS - 5_000) return;

  const save = async (sentry_watch: WatchState) => {
    const { error } = await sb.from('watchdog_state').update({ sentry_watch }).eq('id', true);
    if (error) throw error;
  };
  // Written first, so a slow read is not started again by the next tick.
  const started = { ...previous, checked_at: new Date(now).toISOString() };
  await save(started);

  let read: Awaited<ReturnType<typeof readLiveBugs>>;
  try {
    read = await readLiveBugs();
  } catch (err) {
    logger.warn('[watchdog] could not read Sentry', { reason: err instanceof Error ? err.message : 'unknown' });
    await save({ ...started, failures: (previous.failures ?? 0) + 1 });
    return;
  }
  await save(await tell(started, read, now, process.env.SENTRY_ORG!));
}
