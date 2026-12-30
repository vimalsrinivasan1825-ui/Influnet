import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const lines = vi.hoisted(() => [] as { level: string; msg: string; fields?: unknown }[]);
vi.mock('@/lib/logger', () => {
  const at = (level: string) => (msg: string, fields?: unknown) => lines.push({ level, msg, fields });
  return { logger: { info: at('info'), warn: at('warn'), error: at('error') } };
});

import { runWatchdog } from '@/lib/watchdog/run';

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

function database(opts: { state?: object | null; signals?: object; signalsError?: Error } = {}) {
  const saved: Record<string, unknown>[] = [];
  const sb = {
    rpc: async (fn: string) =>
      fn === 'watchdog_claim'
        ? { data: opts.state === null ? [] : [{ ...state, ...opts.state }], error: null }
        : { data: { ...quiet, ...opts.signals }, error: opts.signalsError ?? null },
    from: () => ({ update: (row: Record<string, unknown>) => ({ eq: async () => (saved.push(row), { error: null }) }) }),
  };
  return { sb: sb as never, saved };
}
const network = (loginOk: boolean, apifyStatus = 200) =>
  vi.stubGlobal('fetch', vi.fn(async (url: string) =>
    url.includes('/auth/v1/health')
      ? { ok: loginOk, status: loginOk ? 200 : 503 }
      : { ok: apifyStatus < 400, status: apifyStatus, json: async () => apify },
  ));
const said = (msg: string) => lines.filter((l) => l.msg === msg);

describe('one watchdog pass', () => {
  beforeEach(() => {
    lines.length = 0;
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

  it('never puts a key in a log line', async () => {
    network(false, 500);
    await runWatchdog(database({ state: { login_failures: 9 }, signals: { codes_refused: 9 } }).sb);
    expect(JSON.stringify(lines)).not.toContain('secret');
  });
});
