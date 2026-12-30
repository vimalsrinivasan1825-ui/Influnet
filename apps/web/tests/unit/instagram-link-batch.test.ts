/**
 * The paid batch (lib/instagram-link-batch.ts): every rule that guards money,
 * and the provider-fault check. No real lookup: fetch and the database are fakes.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

type Row = Record<string, any>;
const rpcCalls: [string, Row][] = [];
const updates: [string, Row][] = [];
let tables: Record<string, Row[]>;
let rpcAnswers: Record<string, (args: Row) => unknown>;

function query(table: string) {
  let rows = [...(tables[table] ?? [])];
  let patch: Row | null = null;
  const chain: any = {
    select: () => chain,
    update: (values: Row) => { patch = values; updates.push([table, values]); return chain; },
    eq: (k: string, v: unknown) => { if (!patch) rows = rows.filter((r) => !(k in r) || r[k] === v); return chain; },
    gte: (k: string, v: string) => { rows = rows.filter((r) => r[k] >= v); return chain; },
    in: (k: string, v: unknown[]) => { rows = rows.filter((r) => v.includes(r[k])); return chain; },
    or: () => chain,
    order: (k: string) => { rows.sort((a, b) => (a[k] < b[k] ? -1 : 1)); return chain; },
    limit: (n: number) => { rows = rows.slice(0, n); return chain; },
    maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
    then: (done: (v: unknown) => unknown) => done({ data: patch ? [{ id: 1 }] : rows, error: null }),
  };
  return chain;
}

vi.mock('@/lib/service-client', () => ({
  serviceRoleClient: () => ({
    from: query,
    rpc: async (name: string, args: Row) => {
      rpcCalls.push([name, args]);
      return { data: rpcAnswers[name]?.(args) ?? null, error: null };
    },
  }),
  privileged: (x: unknown) => x,
}));
let vendorOn = true;
vi.mock('@/lib/feature-flags', () => ({ vendorEnabled: () => vendorOn }));

import { creditToKeep, runLinkChecks } from '@/lib/instagram-link-batch';
import { __resetBreakers, breakerStatus } from '@/lib/circuit-breaker';

const DAY = 86_400_000;
const day = (ago: number) => new Date(Date.now() - ago * DAY + 5.5 * 3600_000).toISOString().slice(0, 10);
const members = (n: number) => Array.from({ length: n }, (_, i) => ({ user_id: `u${i}`, handle: `ig${i}` }));
const item = (i: number, links: string[] = [`https://influnet.io/user${i}`]) => ({
  id: String(1000 + i), username: `ig${i}`, followersCount: 10, private: false,
  externalUrls: links.map((url) => ({ url })),
});

let limits: unknown;
let items: unknown[];
let runStatus: string;
let startAnswer: () => Response;
const calls: { url: string; init: RequestInit }[] = [];

const settings = { id: true, mode: 'report', paid_on: true, price_usd: 0.0026, reserve_pct: 20, batch_size: 50, halted_at: null };
const limitsFor = (max: number, used: number) => ({
  data: {
    limits: { maxMonthlyUsageUsd: max },
    current: { monthlyUsageUsd: used },
    monthlyUsageCycle: { startAt: new Date(Date.now() - 10 * DAY).toISOString(), endAt: new Date(Date.now() + 20 * DAY).toISOString() },
  },
});
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

beforeEach(() => {
  rpcCalls.length = 0; updates.length = 0; calls.length = 0; vendorOn = true;
  __resetBreakers();
  vi.stubEnv('APP_ENV', 'staging');
  vi.stubEnv('APIFY_TOKEN', 'main-token');
  vi.stubEnv('APIFY_TOKEN_BACKUP', 'backup-token');
  tables = {
    instagram_link_settings: [settings],
    instagram_link_runs: [],
    instagram_lookup_spend: [
      { day: day(8), purpose: 'app', est_usd: 0.1 },
      { day: day(1), purpose: 'app', est_usd: 0.07 },
    ],
  };
  rpcAnswers = {
    instagram_link_claim: () => ({ run_id: 7, members: members(3), reserved_usd: 0.0078 }),
    instagram_link_expect: ({ p_user }) => ({ handle: `ig${p_user.slice(1)}`, instagram_id: null, username: `user${p_user.slice(1)}`, previous: [] }),
    instagram_link_finish: () => true,
  };
  limits = limitsFor(100, 1);
  items = [];
  runStatus = 'SUCCEEDED';
  startAnswer = () => json({ data: { id: 'run-1', defaultDatasetId: 'set-1' } }, 201);
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    if (url.includes('/users/me/limits')) return json(limits);
    if (url.includes('/acts/')) return startAnswer();
    if (url.includes('/actor-runs/')) return json({ data: { status: runStatus, defaultDatasetId: 'set-1' } });
    if (url.includes('/datasets/')) return json(items);
    throw new Error(`unexpected ${url}`);
  }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

const finished = () => rpcCalls.filter((c) => c[0] === 'instagram_link_finish').map((c) => c[1]);
const started = () => calls.filter((c) => c.url.includes('/acts/'));

describe('starting a batch', () => {
  it('claims in the database, checks credit, then starts with a ceiling on the main key', async () => {
    expect(await runLinkChecks()).toEqual({ collected: 0, started: 3 });
    expect(rpcCalls[0][0]).toBe('instagram_link_claim');
    expect(calls.map((c) => c.url.split('?')[0])).toEqual([
      'https://api.apify.com/v2/users/me/limits',
      'https://api.apify.com/v2/acts/apify~instagram-profile-scraper/runs',
    ]);
    expect(started()[0].url).toContain('maxTotalChargeUsd=0.0078');
    expect(started()[0].url).toContain('maxItems=3');
    expect(JSON.parse(String(started()[0].init.body))).toEqual({ usernames: ['ig0', 'ig1', 'ig2'], resultsLimit: 1 });
    for (const c of calls) {
      expect((c.init.headers as Row).Authorization).toBe('Bearer main-token');
      expect(c.url).not.toContain('token');
    }
    expect(updates.find((u) => u[0] === 'instagram_link_runs')?.[1]).toEqual({ status: 'running', apify_run_id: 'run-1', dataset_id: 'set-1' });
  });

  it.each([
    ['dev', () => vi.stubEnv('APP_ENV', 'dev'), 'not_live'],
    ['no main key, even with a backup', () => vi.stubEnv('APIFY_TOKEN', ''), 'no_key'],
    ['the vendor switch is off', () => { vendorOn = false; }, 'vendor_off'],
    ['there is not a week of counted signups', () => { tables.instagram_lookup_spend = [{ day: day(3), purpose: 'app', est_usd: 1 }]; }, 'not_enough_history'],
  ])('does nothing paid when %s', async (_name, arrange, reason) => {
    arrange();
    expect(await runLinkChecks()).toEqual({ collected: 0, started: 0, skipped: reason });
    expect(calls).toHaveLength(0);
    expect(rpcCalls).toHaveLength(0);
  });

  it.each([['mode is off', { mode: 'off' }], ['paid checks are off', { paid_on: false }], ['a fault stopped them', { halted_at: '2026-01-01' }]])(
    'is silent when %s', async (_name, over) => {
      tables.instagram_link_settings = [{ ...settings, ...over }];
      expect(await runLinkChecks()).toEqual({ collected: 0, started: 0 });
      expect(calls).toHaveLength(0);
    });

  it('stops at the daily cap without calling Apify', async () => {
    rpcAnswers.instagram_link_claim = () => ({ skip: 'daily_cap' });
    expect((await runLinkChecks()).skipped).toBe('daily_cap');
    expect(calls).toHaveLength(0);
  });

  it('keeps credit back for signups and gives the money back', async () => {
    limits = limitsFor(5, 4.5);
    expect((await runLinkChecks()).skipped).toBe('credit_kept_for_signups');
    expect(started()).toHaveLength(0);
    expect(finished()).toEqual([expect.objectContaining({ p_run: 7, p_status: 'released' })]);
  });

  it.each([
    ['refused', () => { limits = { error: 'no' }; }],
    ['a different shape', () => { limits = { data: { limits: {} } }; }],
  ])('does not run when the credit answer is %s', async (_name, arrange) => {
    arrange();
    expect((await runLinkChecks()).skipped).toBe('credit_unreadable');
    expect(started()).toHaveLength(0);
    expect(finished()).toEqual([expect.objectContaining({ p_status: 'released' })]);
  });

  it('gives the money back when the run is refused, keeps it when the answer is lost', async () => {
    startAnswer = () => json({ error: 'no' }, 402);
    expect((await runLinkChecks()).skipped).toBe('start_failed');
    expect(finished().at(-1)).toMatchObject({ p_status: 'released' });
    startAnswer = () => { throw new Error('socket hang up'); };
    await runLinkChecks();
    expect(finished().at(-1)).toMatchObject({ p_status: 'failed' });
    // Its own breaker: signups use `apify`.
    expect(breakerStatus().apify.consecutiveFailures).toBe(0);
    expect(breakerStatus().apify_recheck.consecutiveFailures).toBeGreaterThan(0);
  });
});

describe('the credit to keep', () => {
  const base = { limitUsd: 100, usedUsd: 0, reservePct: 20, appLast7DaysUsd: 0, recheckThisCycleUsd: 0, daysElapsed: 10, daysLeft: 20 };
  it('is at least the reserve share', () => expect(creditToKeep(base)).toBe(20));
  it('covers signups at last week\'s pace', () => expect(creditToKeep({ ...base, appLast7DaysUsd: 14 })).toBe(40));
  it('or at the month\'s pace when that is higher, our checks left out', () =>
    expect(creditToKeep({ ...base, usedUsd: 35, recheckThisCycleUsd: 5, appLast7DaysUsd: 7 })).toBe(60));
});

describe('collecting a batch', () => {
  const open = (n: number) => {
    tables.instagram_link_runs = [{ id: 7, created_at: new Date().toISOString(), status: 'running', apify_run_id: 'run-1', dataset_id: 'set-1', members: members(n) }];
    tables.instagram_link_settings = [{ ...settings, paid_on: false }];
  };
  const records = () => rpcCalls.filter((c) => c[0] === 'instagram_link_record').map((c) => c[1]);

  it('records each answer and what it cost', async () => {
    open(3);
    items = [item(0), item(1, [])];
    expect(await runLinkChecks()).toEqual({ collected: 3, started: 0 });
    expect(records().map((r) => [r.p_user, r.p_result, r.p_reason, r.p_cost_usd])).toEqual([
      ['u0', 'present', 'link_found', 0.0026],
      ['u1', 'missing', 'links_checked', 0.0026],
      ['u2', 'unknown', 'not_found', 0],
    ]);
    expect(finished()).toEqual([expect.objectContaining({ p_status: 'done', p_actual_usd: 0.0052 })]);
  });

  it('a failed run never reads as "not found"', async () => {
    open(2);
    runStatus = 'FAILED';
    items = [item(0)];
    await runLinkChecks();
    expect(records()[1]).toMatchObject({ p_result: 'unknown', p_reason: 'provider_error' });
    expect(finished()[0]).toMatchObject({ p_status: 'failed' });
  });

  it('leaves a run that is still going', async () => {
    open(2);
    runStatus = 'RUNNING';
    expect((await runLinkChecks()).collected).toBe(0);
    expect(rpcCalls).toHaveLength(0);
  });

  it('30% missing changes nobody and stops paid checks', async () => {
    open(10);
    items = members(10).map((_, i) => item(i, i < 3 ? [] : undefined));
    await runLinkChecks();
    expect(records().filter((r) => r.p_result === 'missing')).toHaveLength(0);
    expect(records().filter((r) => r.p_reason === 'batch_fault')).toHaveLength(3);
    expect(updates.find((u) => u[0] === 'instagram_link_settings')?.[1]).toHaveProperty('halted_at');
  });

  it('20% missing is believed, and bio-text links do not count towards a fault', async () => {
    open(10);
    items = members(10).map((_, i) => item(i, i < 2 ? [] : undefined));
    (items[2] as Row).externalUrls = [];
    (items[2] as Row).biography = 'influnet.io/user2';
    await runLinkChecks();
    expect(records().filter((r) => r.p_result === 'missing')).toHaveLength(3);
    expect(updates.find((u) => u[0] === 'instagram_link_settings')).toBeUndefined();
  });
});
