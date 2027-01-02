import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const lines = vi.hoisted(() => [] as { level: string; msg: string; fields?: unknown }[]);
vi.mock('@/lib/logger', () => {
  const at = (level: string) => (msg: string, fields?: unknown) => lines.push({ level, msg, fields });
  return { logger: { info: at('info'), warn: at('warn'), error: at('error') } };
});

import { forgetSlowReads, runWatchdog } from '@/lib/watchdog/run';

const quiet = {
  codes_refused: 0, codes_unused_in_a_row: 0, confirmed_no_account_in_a_row: 0,
  signups: 3, signups_usual: 3, emails_failed: 0, emails_tried: 0, emails_day: 0, emails_day_cap: 80,
};
const state = {
  login_failures: 0, credit_checked_at: null as string | null, credit_history: {}, credit_last: null,
  stuck_signups_limit: null, unused_codes_limit: null,
};
const apify = {
  data: {
    monthlyUsageCycle: { startAt: new Date(Date.now() - 86_400_000).toISOString(), endAt: new Date(Date.now() + 29 * 86_400_000).toISOString() },
    limits: { maxMonthlyUsageUsd: 5 }, current: { monthlyUsageUsd: 0 },
  },
};

const okJob = { job: 'cleanup', name: 'Daily clean-up', state: 'ok', reason: 'Working.' };

function database(
  opts: { state?: object | null; signals?: object; signalsError?: Error; jobs?: object[]; jobsError?: object; database?: object; databaseError?: object } = {},
) {
  const saved: Record<string, unknown>[] = [];
  const sb = {
    rpc: async (fn: string) =>
      fn === 'job_health'
        ? { data: opts.jobsError ? null : (opts.jobs ?? [okJob]), error: opts.jobsError ?? null }
        : fn === 'database_health'
        ? { data: opts.databaseError ? null : { size_mb: 60, limit_mb: 500, connections: 12, connections_max: 60, ...opts.database }, error: opts.databaseError ?? null }
        : fn === 'watchdog_claim'
        ? { data: opts.state === null ? [] : [{ ...state, ...opts.state }], error: null }
        : { data: { ...quiet, ...opts.signals }, error: opts.signalsError ?? null },
    from: () => ({ update: (row: Record<string, unknown>) => ({ eq: async () => (saved.push(row), { error: null }) }) }),
  };
  return { sb: sb as never, saved };
}
const metrics = (available: number) => `node_memory_MemTotal_bytes{service_type="db"} 2.097152e+09
node_memory_MemAvailable_bytes{service_type="db"} ${available * 1_048_576}
node_memory_SwapTotal_bytes{service_type="db"} 1.048576e+09
node_memory_SwapFree_bytes{service_type="db"} 1.048576e+09
`;
const network = (loginOk: boolean, apifyStatus = 200, freeMb: number | null = 1400) =>
  vi.stubGlobal('fetch', vi.fn(async (url: string) =>
    url.includes('/auth/v1/health')
      ? { ok: loginOk, status: loginOk ? 200 : 503 }
      : url.includes('/privileged/metrics')
      ? { ok: freeMb !== null, status: freeMb === null ? 503 : 200, text: async () => metrics(freeMb ?? 0) }
      : { ok: apifyStatus < 400, status: apifyStatus, json: async () => apify },
  ));
const said = (msg: string) => lines.filter((l) => l.msg === msg);

describe('one watchdog pass', () => {
  beforeEach(() => {
    lines.length = 0;
    forgetSlowReads();
    vi.stubEnv('APIFY_TOKEN', 'main-secret');
    vi.stubEnv('APIFY_TOKEN_BACKUP', '');
    network(true);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('writes ok when everything was read', async () => {
    const { sb } = database();
    expect(await runWatchdog(sb)).toEqual({ ran: true, alerts: [] });
    expect(said('[watchdog] ok')).toHaveLength(1);
    expect(said('[alert]')).toHaveLength(0);
  });

  it('does nothing when another copy of the app has the minute', async () => {
    const { sb } = database({ state: null });
    expect(await runWatchdog(sb)).toEqual({ ran: false, alerts: [] });
    expect(lines).toEqual([]);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('never writes ok when the counts could not be read', async () => {
    const { sb } = database({ signalsError: new Error('no database') });
    await expect(runWatchdog(sb)).rejects.toThrow('no database');
    expect(said('[watchdog] ok')).toHaveLength(0);
  });

  it('never writes ok when the credit could not be read, but still judges the rest', async () => {
    network(true, 500);
    const { sb, saved } = database({ signals: { codes_refused: 3 } });
    await runWatchdog(sb);
    expect(said('[watchdog] ok')).toHaveLength(0);
    expect(said('[alert]')).toHaveLength(1);
    // Not marked as checked, so the next minute tries again.
    expect(saved[0]).not.toHaveProperty('credit_checked_at');
  });

  it('counts failed logins across passes and resets on one good answer', async () => {
    network(false);
    const third = database({ state: { login_failures: 2 } });
    expect((await runWatchdog(third.sb)).alerts.map((a) => a.name)).toEqual(['login_down']);
    expect(third.saved[0].login_failures).toBe(3);
    network(true);
    const back = database({ state: { login_failures: 3 } });
    expect((await runWatchdog(back.sb)).alerts).toEqual([]);
    expect(back.saved[0].login_failures).toBe(0);
  });

  it('asks Apify once an hour and remembers the answer in between', async () => {
    const { sb } = database({
      state: { credit_checked_at: new Date().toISOString(), credit_last: [{ key: 'main', days_left: 2 }] },
    });
    expect((await runWatchdog(sb)).alerts.map((a) => a.name)).toEqual(['instagram_credit_low']);
    expect(vi.mocked(fetch).mock.calls.every(([u]) => !String(u).includes('apify'))).toBe(true);
  });

  it('says the job check is not available once, and never that the jobs are fine', async () => {
    const jobsError = { code: 'PGRST202', message: 'Could not find the function public.job_health' };
    await runWatchdog(database({ jobsError }).sb);
    await runWatchdog(database({ jobsError }).sb);
    expect(said('[watchdog] the scheduled job check is not available here')).toHaveLength(1);
    expect(said('[watchdog] ok').map((l) => (l.fields as { jobs: string }).jobs)).toEqual(['not_available', 'not_available']);
  });

  it('never writes ok when the job check exists but fails', async () => {
    await runWatchdog(database({ jobsError: { code: '57014', message: 'timed out' } }).sb);
    expect(said('[watchdog] ok')).toHaveLength(0);
  });

  it('raises a job that is late, failing or blocked, and no other', async () => {
    const job = (id: string, state: string, reason: string) => ({ job: id, name: id, state, reason });
    const { alerts } = await runWatchdog(
      database({
        jobs: [
          job('a', 'ok', 'Working.'), job('b', 'off', 'Switched off.'), job('c', 'waiting', 'No run yet.'),
          job('d', 'late', 'No good run today.'), job('e', 'failing', 'boom 42'), job('f', 'blocked', 'No address.'),
        ],
      }).sb,
    );
    expect(alerts.map((a) => a.text)).toEqual([
      'Scheduled job "d" is late. No good run today.',
      'Scheduled job "e" is failing.',
      'Scheduled job "f" is blocked. No address.',
    ]);
  });

  it('raises a database that is nearly full', async () => {
    const { alerts } = await runWatchdog(database({ database: { size_mb: 480 } }).sb);
    expect(alerts.map((a) => a.name)).toEqual(['database_full']);
  });

  it('says once that the database size check is missing, and is not well when it fails', async () => {
    const databaseError = { code: 'PGRST202', message: 'no function' };
    await runWatchdog(database({ databaseError }).sb);
    await runWatchdog(database({ databaseError }).sb);
    expect(said('[watchdog] the database size check is not available here')).toHaveLength(1);
    expect(said('[watchdog] ok')).toHaveLength(2);
    await runWatchdog(database({ databaseError: { code: '57014', message: 'timed out' } }).sb);
    expect(said('[watchdog] ok')).toHaveLength(2);
  });

  it('treats an empty job list as broken', async () => {
    const { alerts } = await runWatchdog(database({ jobs: [] }).sb);
    expect(alerts.map((a) => a.name)).toEqual(['jobs_unknown']);
  });

  it('says so when Sentry has not been readable for an hour', async () => {
    vi.stubEnv('APP_ENV', 'staging');
    vi.stubEnv('SENTRY_API_TOKEN', 't');
    vi.stubEnv('SENTRY_ORG', 'o');
    vi.stubEnv('SENTRY_PROJECT', 'p');
    vi.stubEnv('TEAMS_ALERTS_WEBHOOK_URL', 'https://example.invalid/hook');
    const state = { sentry_watch: { failures: 6, checked_at: new Date().toISOString() } };
    const { alerts } = await runWatchdog(database({ state }).sb);
    expect(alerts.map((a) => a.name)).toContain('sentry_watch_failing');
  });

  it('reads jobs, size and memory every five minutes, and the counts every minute', async () => {
    const { sb } = database();
    const rpc = vi.spyOn(sb as { rpc: (fn: string) => unknown }, 'rpc');
    await runWatchdog(sb);
    await runWatchdog(sb);
    const asked = (fn: string) => rpc.mock.calls.filter(([f]) => f === fn).length;
    expect([asked('watchdog_signals'), asked('job_health'), asked('database_health')]).toEqual([2, 1, 1]);
    expect(vi.mocked(fetch).mock.calls.filter(([u]) => String(u).includes('metrics'))).toHaveLength(1);
    expect(said('[watchdog] ok')).toHaveLength(2);
  });

  it('raises low memory, and a metrics page that is down does not stop the checks', async () => {
    network(true, 200, 300);
    expect((await runWatchdog(database().sb)).alerts.map((a) => a.name)).toEqual(['database_memory_low']);
    forgetSlowReads();
    network(true, 200, null);
    expect((await runWatchdog(database().sb)).alerts).toEqual([]);
    expect(said('[watchdog] ok')).toHaveLength(2);
    expect(said('[watchdog] could not read the database memory')).toHaveLength(1);
  });

  it('never puts a key in a log line', async () => {
    network(false, 500);
    await runWatchdog(database({ state: { login_failures: 9 }, signals: { codes_refused: 9 } }).sb);
    expect(JSON.stringify(lines)).not.toContain('secret');
  });
});
