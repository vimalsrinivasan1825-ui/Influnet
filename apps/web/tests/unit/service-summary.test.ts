import { describe, expect, it, vi } from 'vitest';
import {
  addMonths, advise, billingPeriod, calendarMonth, daysInPeriod, daysPassed, expectedByEnd, lastsDays, money, nextRenewal,
} from '@/lib/service-summary/math';
import { monthTotal, overall, summaryCard } from '@/lib/service-summary/card';
import { readServices, withPlan, type Context, type Plan, type Row } from '@/lib/service-summary/readers';

const at = (iso: string) => new Date(iso);
const day = (d: Date) => d.toISOString().slice(0, 10);

describe('the arithmetic', () => {
  const january = calendarMonth(at('2027-01-11T00:00:00Z'));

  it('is spent ÷ days passed × days in the period', () => {
    expect(daysInPeriod(january)).toBe(31);
    expect(daysPassed(january, at('2027-01-11T00:00:00Z'))).toBe(10);
    expect(expectedByEnd(100, january, at('2027-01-11T00:00:00Z'))).toBe(310);
  });

  it('counts at least one day in the first hours, and never more than the period', () => {
    expect(expectedByEnd(2, january, at('2027-01-01T01:00:00Z'))).toBe(62);
    expect(daysPassed(january, at('2027-03-01T00:00:00Z'))).toBe(31);
  });

  it('has no day count when nothing is being used', () => {
    expect(lastsDays(10, 0, january, at('2027-01-11T00:00:00Z'))).toBeNull();
    expect(lastsDays(50, 100, january, at('2027-01-11T00:00:00Z'))).toBe(5);
  });

  it('keeps to the day of the month, or the last day a short month has', () => {
    const jan31 = at('2027-01-31T00:00:00Z');
    expect(day(addMonths(jan31, 1))).toBe('2027-02-28');
    expect(day(addMonths(jan31, 2))).toBe('2027-03-31');
    expect(day(addMonths(at('2028-01-31T00:00:00Z'), 1))).toBe('2028-02-29');
  });

  it('finds the billing period around now from any renewal date', () => {
    const p = billingPeriod('2026-12-28', 'monthly', at('2027-01-10T00:00:00Z'));
    expect([day(p.start), day(p.end), daysInPeriod(p)]).toEqual(['2026-12-28', '2027-01-28', 31]);
    const before = billingPeriod('2027-05-15', 'monthly', at('2027-01-10T00:00:00Z'));
    expect([day(before.start), day(before.end)]).toEqual(['2026-12-15', '2027-01-15']);
    const yearly = billingPeriod('2025-03-01', 'yearly', at('2027-01-10T00:00:00Z'));
    expect([day(yearly.start), day(yearly.end)]).toEqual(['2026-03-01', '2027-03-01']);
  });

  it('gives the next renewal by the date in India, today included', () => {
    expect(day(nextRenewal('2026-12-28', 'monthly', at('2027-01-10T00:00:00Z')))).toBe('2027-01-28');
    // 20:00 UTC on the 27th is already the 28th in India.
    expect(day(nextRenewal('2026-12-28', 'monthly', at('2027-01-27T20:00:00Z')))).toBe('2027-01-28');
  });

  it('advises by what is left and how long it lasts', () => {
    expect(advise({ left: 0, lasts: null, resetsIn: 10 })).toBe('now');
    expect(advise({ left: 50, limit: 100, lasts: 2, resetsIn: 10 })).toBe('now');
    expect(advise({ left: 50, limit: 100, lasts: 8, resetsIn: 10 })).toBe('soon');
    expect(advise({ left: 50, limit: 100, lasts: 20, resetsIn: 10 })).toBe('fine');
    expect(advise({ left: 5, limit: 100, lasts: 20, resetsIn: 10 })).toBe('soon');
    expect(advise({ left: 100, lasts: 10, resetsIn: null })).toBe('soon');
    expect(advise({ left: 100, lasts: 60, resetsIn: null })).toBe('fine');
  });

  it('writes money without converting it', () => {
    expect(money(0.01, 'USD')).toBe('$0.01');
    expect(money(2790.4, 'INR')).toBe('Rs 2,790');
  });
});

// ── Readers ────────────────────────────────────────────────────────────────

const NOW = at('2027-01-11T00:00:00Z');
const plan = (p: Partial<Plan> & { key: string }): Plan =>
  ({ price: null, currency: null, cycle: null, renews_on: null, monthly_limit: null, daily_limit: null, low_mark: null, ...p });

type Answer = [number, unknown];
function context(answers: Record<string, Answer>, more: Partial<Context> = {}) {
  const asked: string[] = [];
  const ctx: Context = {
    now: NOW,
    env: {},
    plans: new Map(),
    fetch: (async (url: string) => {
      asked.push(url);
      const hit = Object.entries(answers).find(([part]) => url.includes(part));
      if (!hit) throw new Error(`no route to ${url}`);
      return new Response(JSON.stringify(hit[1][1]), { status: hit[1][0] });
    }) as unknown as typeof fetch,
    emailsSince: async () => 0,
    smsSince: async () => 0,
    vendorOn: () => true,
    chat: async () => ({}),
    ...more,
  };
  return { ctx, asked };
}
const row = async (ctx: Context, key: string) => (await readServices(ctx)).find((r) => r.key === key)!;

const apifyAnswers = (used: number, max: number): Record<string, Answer> => ({
  '/users/me/limits': [200, { data: { monthlyUsageCycle: { startAt: '2027-01-01T00:00:00Z', endAt: '2027-01-31T23:59:59Z' }, current: { monthlyUsageUsd: used }, limits: { maxMonthlyUsageUsd: max } } }],
  '/users/me': [200, { data: { plan: { monthlyBasePriceUsd: 19, monthlyUsageCreditsUsd: 19 } } }],
});

describe('the readers', () => {
  it('say "not set up" for every service this server has no key for, and ask nobody', async () => {
    const { ctx, asked } = context({});
    const rows = await readServices(ctx);
    for (const key of ['apify', 'azure', 'supabase', 'cloudinary', 'resend', 'twofactor', 'stream', 'razorpay', 'posthog']) {
      expect(rows.find((r) => r.key === key)?.state, key).toBe('not_set_up');
    }
    // Only the two status pages, which need no key.
    expect(asked.every((u) => u.includes('/api/v2/status.json'))).toBe(true);
  });

  it('say "could not check", never "working", when a read fails', async () => {
    const env = { APIFY_TOKEN: 't', RAZORPAY_KEY_ID: 'a', RAZORPAY_KEY_SECRET: 'b', TWOFACTOR_API_KEY: 'k', STREAM_API_KEY: 's', STREAM_API_SECRET: 'x' };
    const { ctx } = context(
      { '/users/me': [500, {}], 'razorpay.com': [503, {}], '2factor.in': [200, { Status: 'Error', Details: 'Invalid' }], 'status.sentry.io': [200, {}] },
      { env, chat: async () => { throw new Error('down'); } },
    );
    for (const key of ['apify', 'razorpay', 'twofactor', 'stream', 'expo']) expect((await row(ctx, key)).state, key).toBe('could_not_check');
    // A status page that says nothing useful is not "working" either.
    expect((await row(ctx, 'sentry')).state).not.toBe('working');
  });

  it('say how full the database is, and when to move to a bigger plan', async () => {
    const env = { NEXT_PUBLIC_SUPABASE_URL: 'https://x.supabase.co', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'k' };
    const up: Record<string, Answer> = { '/auth/v1/health': [200, {}] };
    const at = async (size_mb: number, limit: number | null = 500) =>
      row(context(up, {
        env,
        plans: new Map([['supabase', plan({ key: 'supabase', storage_limit_mb: limit })]]),
        database: async () => ({ size_mb, connections: 12, connections_max: 60 }),
      }).ctx, 'supabase');
    expect(await at(100)).toMatchObject({ state: 'working', left: '400 of 500 MB of space', spent: '100 MB stored', advice: 'fine' });
    expect((await at(100)).note).toContain('12 of 60 connections in use.');
    expect((await at(410)).advice).toBe('soon');
    expect(await at(500)).toMatchObject({ state: 'problem', advice: 'now' });
    expect((await at(100, null)).advice).toBeUndefined();
    // Sign-in answers, the size does not: said out loud, not left blank.
    expect((await row(context(up, { env, database: async () => null }).ctx, 'supabase')).note).toContain('could not be read');
  });

  it('keep an error and a key out of the card', async () => {
    const { ctx } = context({}, { env: { TWOFACTOR_API_KEY: 'secret-key' } });
    const card = JSON.stringify(summaryCard(await readServices(ctx), NOW));
    expect(card).not.toContain('secret-key');
    expect(card).not.toContain('no route');
  });

  // One account per key: the main one is free, the spare is paid.
  const two = (mainUsed: number, spareUsed: number) => {
    const { ctx } = context({}, {
      env: { APIFY_TOKEN: 'main', APIFY_TOKEN_BACKUP: 'spare' },
      fetch: (async (url: string, init: RequestInit) => {
        const spare = String((init.headers as Record<string, string>)?.Authorization).includes('spare');
        if (url.includes('/users/me/limits')) {
          return Response.json({ data: { monthlyUsageCycle: { startAt: '2027-01-01T00:00:00Z', endAt: '2027-01-31T23:59:59Z' },
            current: { monthlyUsageUsd: spare ? spareUsed : mainUsed }, limits: { maxMonthlyUsageUsd: spare ? 30 : 5 } } });
        }
        if (url.includes('/users/me')) return Response.json({ data: { plan: { monthlyBasePriceUsd: spare ? 19 : 0, monthlyUsageCreditsUsd: spare ? 19 : 5 } } });
        return Response.json({});
      }) as unknown as typeof fetch,
    });
    return row(ctx, 'apify');
  };

  it('judge the two Apify accounts together', async () => {
    // The main one is nearly out, which on its own would be "recharge now".
    expect(await two(4.9, 0)).toMatchObject({
      state: 'working', left: '$30.10 of $35.00', spent: '$4.90', monthEnd: '$15.19', advice: 'fine',
      cost: { amount: 19, currency: 'USD' },
    });
    const out = await two(5, 0.5);
    expect(out).toMatchObject({ state: 'working', advice: 'fine' });
    expect(out.note).toContain('The spare account is doing the checks');
  });

  it('warn when both together will not last, and call both used up a problem', async () => {
    expect(await two(5, 20)).toMatchObject({ advice: 'soon', monthEnd: '$35.00' });
    expect(await two(5, 30)).toMatchObject({ state: 'problem', advice: 'now', lasts: 'used up' });
  });

  it('do not read a missing number as zero', async () => {
    const { ctx } = context({ '/users/me': [200, { data: {} }] }, { env: { APIFY_TOKEN: 't' } });
    expect((await row(ctx, 'apify')).state).toBe('could_not_check');
  });

  it('add up Azure by its own currency, biggest first', async () => {
    const { ctx } = context({}, {
      azureCost: async () => ({ properties: {
        columns: [{ name: 'Cost' }, { name: 'ServiceName' }, { name: 'Currency' }],
        rows: [[100, 'Registry', 'INR'], [900, 'Container Apps', 'INR']],
      } }),
    });
    const azure = await row(ctx, 'azure');
    expect(azure).toMatchObject({ state: 'working', spent: 'Rs 1,000', monthEnd: 'Rs 3,100', advice: 'none' });
    expect(azure.note).toContain('Container Apps Rs 900, Registry Rs 100');
  });

  it('sign in to Azure with the read-only account, and wait once when told to slow down', async () => {
    vi.useFakeTimers();
    const env = { AZURE_COST_TENANT_ID: 't', AZURE_COST_CLIENT_ID: 'c', AZURE_COST_CLIENT_SECRET: 's', AZURE_COST_SUBSCRIPTION_ID: 'sub' };
    let queries = 0;
    const costs = { properties: { columns: [{ name: 'Cost' }, { name: 'ServiceName' }, { name: 'Currency' }], rows: [[10, 'Registry', 'INR']] } };
    const fetch = vi.fn(async (url: string) => {
      if (new URL(url).hostname === 'login.microsoftonline.com') return Response.json({ access_token: 'tok' });
      if (new URL(url).hostname !== 'management.azure.com') return Response.json({});
      queries += 1;
      return queries === 1 ? new Response('{}', { status: 429 }) : Response.json(costs);
    });
    const pending = row(context({}, { env, fetch: fetch as unknown as typeof globalThis.fetch }).ctx, 'azure');
    await vi.advanceTimersByTimeAsync(30_000);
    expect(await pending).toMatchObject({ state: 'working', spent: 'Rs 10' });
    expect(queries).toBe(2);
    vi.useRealTimers();
  });

  it('count our own email against the plan, and say when no limit was entered', async () => {
    const env = { RESEND_API_KEY: 'r' };
    const restricted: Record<string, Answer> = { 'api.resend.com': [401, { name: 'restricted_api_key' }] };
    const none = await row(context(restricted, { env, emailsSince: async () => 300 }).ctx, 'resend');
    expect(none).toMatchObject({ state: 'working', spent: '300 emails', monthEnd: 'about 930 emails' });
    expect(none.left).toBeUndefined();
    expect(none.note).toContain('has not been entered');

    const plans = new Map([['resend', plan({ key: 'resend', monthly_limit: 3000, daily_limit: 100 })]]);
    const near = await row(context(restricted, { env, plans, emailsSince: async (since) => (since.getUTCDate() === 10 ? 85 : 300) }).ctx, 'resend');
    expect(near).toMatchObject({ left: '15 of 100 a day, 2,700 of 3,000 this month', advice: 'soon' });

    const unread = await row(context(restricted, { env, emailsSince: async () => null }).ctx, 'resend');
    expect(unread.state).toBe('could_not_check');
    const refused = await row(context({ 'api.resend.com': [401, { name: 'validation_error' }] }, { env }).ctx, 'resend');
    expect(refused.state).toBe('problem');
  });

  it('time the text message balance by our own sends', async () => {
    const answers: Record<string, Answer> = { '2factor.in': [200, { Status: 'Success', Details: '100' }] };
    const env = { TWOFACTOR_API_KEY: 'k' };
    const busy = await row(context(answers, { env, smsSince: async () => 70 }).ctx, 'twofactor');
    expect(busy).toMatchObject({ left: '100 messages', lasts: 'about 10 days', advice: 'soon' });
    // Nothing sent and no warning level: no advice is made up.
    const quiet = await row(context(answers, { env }).ctx, 'twofactor');
    expect([quiet.lasts, quiet.advice]).toEqual([undefined, undefined]);
  });

  it('read Sentry events against the entered limit', async () => {
    const env = { SENTRY_API_TOKEN: 't', SENTRY_ORG: 'o' };
    const plans = new Map([['sentry', plan({ key: 'sentry', monthly_limit: 5000 })]]);
    const { ctx } = context({ 'stats_v2': [200, { groups: [{ by: { outcome: 'accepted' }, totals: { 'sum(quantity)': 1000 } }] }] }, { env, plans });
    expect(await row(ctx, 'sentry')).toMatchObject({ left: '4,000 of 5,000 reports', spent: '1,000 reports', monthEnd: 'about 3,100 reports', advice: 'fine' });
  });

  it('find the Sentry organisation from the key when it is not set', async () => {
    const { ctx, asked } = context(
      { 'stats_v2': [200, { groups: [] }], '/api/0/organizations/': [200, [{ slug: 'only-one' }]] },
      { env: { SENTRY_API_TOKEN: 't' } },
    );
    expect(await row(ctx, 'sentry')).toMatchObject({ state: 'working', spent: '0 reports' });
    expect(asked.some((u) => u.includes('/only-one/stats_v2/'))).toBe(true);
  });

  it('say a vendor we switched off is off', async () => {
    const { ctx } = context({ 'razorpay.com': [200, {}] }, { env: { RAZORPAY_KEY_ID: 'a', RAZORPAY_KEY_SECRET: 'b' }, vendorOn: () => false });
    expect((await row(ctx, 'razorpay')).state).toBe('off');
  });
});

describe('the plans the owner typed in', () => {
  const base: Row = { key: 'supabase', name: 'Database', state: 'working' };

  it('add a monthly price to the month and say when it renews', () => {
    const out = withPlan(base, plan({ key: 'supabase', price: 25, currency: 'USD', cycle: 'monthly', renews_on: '2026-12-12' }), NOW);
    expect(out.cost).toEqual({ amount: 25, currency: 'USD' });
    expect(out.note).toBe('$25.00 a month, renews 12 Jan (tomorrow).');
  });

  it('count a yearly price only in the month it is paid', () => {
    const yearly = plan({ key: 'supabase', price: 99, currency: 'USD', cycle: 'yearly', renews_on: '2026-03-01' });
    expect(withPlan(base, yearly, NOW).cost).toBeUndefined();
    expect(withPlan(base, yearly, at('2027-03-01T04:00:00Z')).cost).toEqual({ amount: 99, currency: 'USD' });
  });

  it('call a price of nothing a free plan', () => {
    const out = withPlan(base, plan({ key: 'supabase', price: 0, currency: 'USD', renews_on: '2026-12-14' }), NOW);
    expect(out.note).toBe('Free plan, resets 14 Jan (in 3 days).');
    expect(out.cost).toEqual({ amount: 0, currency: 'USD' });
  });

  it('change nothing when nothing was entered', () => {
    expect(withPlan(base, plan({ key: 'supabase' }), NOW)).toBe(base);
  });
});

describe('the card', () => {
  const rows: Row[] = [
    { key: 'a', name: 'A', state: 'working', cost: { amount: 1000, currency: 'INR' } },
    { key: 'b', name: 'B', state: 'not_set_up' },
  ];

  it('never says all working about something it did not look at', () => {
    expect(overall([rows[0]])).toBe('All services working.');
    expect(overall(rows)).toBe('Everything checked is working. 1 cannot be checked yet.');
    expect(overall([...rows, { key: 'c', name: 'C', state: 'could_not_check' }])).toBe('1 needs attention. 1 cannot be checked yet.');
    expect(overall([{ ...rows[0], advice: 'now' }, { ...rows[0], state: 'problem' }])).toBe('2 need attention.');
  });

  it('keeps currencies apart and names what is left out of the total', () => {
    expect(monthTotal([...rows, { key: 'c', name: 'C', state: 'working', cost: { amount: 5, currency: 'USD' } }])).toBe(
      'Expected cost this month: about Rs 1,000 + $5.00, for A, C. Not in that figure: B.',
    );
    expect(monthTotal([rows[1]])).toContain('not available');
  });

  it('says "not available" rather than leaving a gap, and can be marked as a sample', () => {
    const card = JSON.stringify(summaryCard(rows, NOW, 'SAMPLE · Influnet services'));
    expect(card).toContain('SAMPLE · Influnet services · Mon 11 Jan');
    // A service with no figures at all says so once; one with some says which are missing.
    expect(card).toContain('Balance and use: not available');
    vi.stubEnv('APP_ENV', 'dev');
    expect(JSON.stringify(summaryCard(rows, NOW))).toContain('TEST SITE, not live');
    vi.stubEnv('APP_ENV', 'staging');
    expect(JSON.stringify(summaryCard(rows, NOW))).not.toContain('TEST SITE');
    vi.unstubAllEnvs();
    expect(JSON.stringify(summaryCard([{ ...rows[0], spent: 'Rs 1' }], NOW))).toContain('Left: not available');
  });
});
