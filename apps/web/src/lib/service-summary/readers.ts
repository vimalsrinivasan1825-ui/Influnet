/**
 * One reader per service for the daily summary. The rules:
 *   • a number is shown only if the service (or our own records) gave it;
 *   • no way to read it is "not available";
 *   • a read that fails is "could not check", never "working".
 * Errors are not passed on: an address can carry a key, and the card goes to
 * people who must not see bug details.
 */
import { posthogApiBase, sentryApiBase } from '@/lib/observability-dashboard';
import {
  advise, billingPeriod, calendarMonth, daysInPeriod, daysPassed, daysUntilEnd, expectedByEnd, lastsDays,
  money, nextRenewal, shortDate, todayIst, worst, DAY_MS,
  type Advice, type Currency, type Cycle, type Period,
} from './math';

export type State = 'working' | 'problem' | 'could_not_check' | 'not_set_up' | 'off';

export interface Row {
  key: string;
  name: string;
  state: State;
  left?: string;
  spent?: string;
  monthEnd?: string;
  lasts?: string;
  advice?: Advice;
  note?: string;
  /** How long the reading took. */
  ms?: number;
  /** What this month will cost, where it is known. */
  cost?: { amount: number; currency: Currency };
}

/** What the owner typed in for a service (service_plans). Every field may be empty. */
export interface Plan {
  key: string;
  price: number | null;
  currency: Currency | null;
  cycle: Cycle | null;
  renews_on: string | null;
  monthly_limit: number | null;
  daily_limit: number | null;
  low_mark: number | null;
  storage_limit_mb?: number | null;
}

export interface Context {
  now: Date;
  env: Record<string, string | undefined>;
  plans: Map<string, Plan>;
  fetch: typeof fetch;
  /** Our own counts since a moment; null when they cannot be read. */
  emailsSince(since: Date): Promise<number | null>;
  smsSince(since: Date): Promise<number | null>;
  /** False when we switched the vendor off ourselves. */
  vendorOn(key: 'vendor_apify' | 'vendor_razorpay' | 'vendor_stream' | 'vendor_resend' | 'vendor_expo_push'): boolean;
  /** How full the database is; null when it cannot be read. */
  database?(): Promise<{ size_mb: number; connections: number; connections_max: number } | null>;
  /** Resolves when chat answers. */
  chat(): Promise<unknown>;
  /** Summary emails about to go out, so today's count includes them. */
  extraEmails?: number;
  /** The Azure cost query. Replaced for a preview made with someone's own login. */
  azureCost?: () => Promise<unknown>;
  /** Somebody is waiting for the answer, so nothing pauses to try again. */
  quick?: boolean;
}

class ReadFailed extends Error {
  constructor(readonly status?: number) {
    super('read failed');
  }
}

export async function get(ctx: Context, url: string, init: RequestInit = {}): Promise<{ status: number; body: any }> {
  const res = await ctx.fetch(url, { ...init, signal: AbortSignal.timeout(15_000), cache: 'no-store' });
  let body: any = null;
  try {
    body = await res.json();
  } catch {
    // Not every answer is JSON, and some readers only need the status.
  }
  return { status: res.status, body };
}

export async function json(ctx: Context, url: string, init: RequestInit = {}): Promise<any> {
  const { status, body } = await get(ctx, url, init);
  if (status !== 200 || !body) throw new ReadFailed(status);
  return body;
}

export const bearer = (token: string) => ({ headers: { Authorization: `Bearer ${token}` } });
const basic = (user: string, pass: string) => ({ headers: { Authorization: `Basic ${Buffer.from(`${user}:${pass}`).toString('base64')}` } });

/** A finite number, or the read failed. */
export function num(value: unknown): number {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (typeof n !== 'number' || !Number.isFinite(n)) throw new ReadFailed();
  return n;
}

const count = (n: number) => Math.round(n).toLocaleString('en-IN');

function lastsText(lasts: number | null, period: Period | null, now: Date): string | undefined {
  if (lasts === null) return undefined;
  if (period && lasts >= daysUntilEnd(period, now)) return `lasts until it resets on ${shortDate(period.end)}`;
  return lasts < 1 ? 'less than a day' : `about ${Math.floor(lasts)} days`;
}

interface ApifyAccount {
  who: 'Main' | 'Spare';
  used: number;
  max: number;
  period: Period;
  base: number | null;
  included: number | null;
}

async function apifyAccount(ctx: Context, who: ApifyAccount['who'], token: string): Promise<ApifyAccount> {
  const [limits, me] = await Promise.all([
    json(ctx, 'https://api.apify.com/v2/users/me/limits', bearer(token)),
    json(ctx, 'https://api.apify.com/v2/users/me', bearer(token)),
  ]);
  const cycle = limits.data?.monthlyUsageCycle;
  const start = new Date(String(cycle?.startAt));
  const end = new Date(String(cycle?.endAt));
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) throw new ReadFailed();
  const plan = me.data?.plan;
  return {
    who,
    used: num(limits.data?.current?.monthlyUsageUsd),
    max: num(limits.data?.limits?.maxMonthlyUsageUsd),
    period: { start, end },
    base: typeof plan?.monthlyBasePriceUsd === 'number' ? plan.monthlyBasePriceUsd : null,
    included: typeof plan?.monthlyUsageCreditsUsd === 'number' ? plan.monthlyUsageCreditsUsd : null,
  };
}

/**
 * The two accounts are one allowance: the app moves to the spare when the main
 * one refuses (lib/apify-keys.ts), so the main one running out is expected and
 * the advice is about what is left across both.
 */
async function apify(ctx: Context): Promise<Row> {
  const base = { key: 'apify', name: 'Instagram checks (Apify)' };
  const keys = ([['Main', ctx.env.APIFY_TOKEN], ['Spare', ctx.env.APIFY_TOKEN_BACKUP]] as const)
    .filter((k): k is readonly ['Main' | 'Spare', string] => Boolean(k[1]));
  if (!keys.length) return { ...base, state: 'not_set_up', note: 'No key on this server.' };
  // If one cannot be read, the total is not known.
  const accounts = await Promise.all(keys.map(([who, token]) => apifyAccount(ctx, who, token)));

  const sum = (of: (a: ApifyAccount) => number) => accounts.reduce((n, a) => n + of(a), 0);
  const leftIn = (a: ApifyAccount) => Math.max(a.max - a.used, 0);
  const left = sum(leftIn);
  const max = sum((a) => a.max);
  const used = sum((a) => a.used);
  const perDay = sum((a) => a.used / daysPassed(a.period, ctx.now));
  const lasts = perDay > 0 ? left / perDay : null;
  const period = accounts.reduce((p, a) => (a.period.end > p.end ? a.period : p), accounts[0].period);
  // It stops at the limit, so it cannot spend past it.
  const expected = Math.min(perDay * daysInPeriod(period), Math.max(max, used));
  const priced = accounts.every((a) => a.base !== null && a.included !== null);
  const each = accounts.map((a) => {
    const plan = a.base ? `plan ${money(a.base, 'USD')} a month` : a.base === 0 ? 'free plan' : null;
    return `${a.who}: ${money(leftIn(a), 'USD')} of ${money(a.max, 'USD')} left${plan ? ` (${plan})` : ''}.`;
  });
  return {
    ...base,
    state: !ctx.vendorOn('vendor_apify') ? 'off' : left <= 0 ? 'problem' : 'working',
    left: `${money(left, 'USD')} of ${money(max, 'USD')}`,
    spent: money(used, 'USD'),
    monthEnd: money(expected, 'USD'),
    lasts: left <= 0 ? 'used up' : lastsText(lasts, period, ctx.now),
    advice: advise({ left, limit: max, lasts, resetsIn: daysUntilEnd(period, ctx.now) }),
    note: [
      ...each,
      accounts.length === 1 ? 'Only one key is on this server.' : null,
      accounts.length > 1 && leftIn(accounts[0]) <= 0 && left > 0 ? 'The spare account is doing the checks, as planned.' : null,
      `Resets ${shortDate(period.end)}.`,
      left <= 0 ? 'Checks are refused until then, or until an account is topped up.' : null,
    ].filter(Boolean).join(' '),
    ...(priced ? { cost: { amount: sum((a) => a.base!) + Math.max(expected - sum((a) => a.included!), 0), currency: 'USD' as const } } : {}),
  };
}

/**
 * A read-only sign-in: the server's own Azure identity when it has been given one
 * (no password exists), else the one from scripts/setup-azure-cost-reader.sh.
 */
export const azureSignIn = (e: Context['env']) =>
  Boolean((e.IDENTITY_ENDPOINT && e.IDENTITY_HEADER) || (e.AZURE_COST_TENANT_ID && e.AZURE_COST_CLIENT_ID && e.AZURE_COST_CLIENT_SECRET));

export async function azureToken(ctx: Context): Promise<string> {
  const e = ctx.env;
  if (e.IDENTITY_ENDPOINT && e.IDENTITY_HEADER) {
    const query = new URLSearchParams({ resource: 'https://management.azure.com/', 'api-version': '2019-08-01' });
    return (await json(ctx, `${e.IDENTITY_ENDPOINT}?${query}`, { headers: { 'X-IDENTITY-HEADER': e.IDENTITY_HEADER } })).access_token;
  }
  const token = await json(ctx, `https://login.microsoftonline.com/${e.AZURE_COST_TENANT_ID}/oauth2/v2.0/token`, {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: e.AZURE_COST_CLIENT_ID!,
      client_secret: e.AZURE_COST_CLIENT_SECRET!,
      scope: 'https://management.azure.com/.default',
    }),
  });
  return token.access_token;
}

async function azureQuery(ctx: Context): Promise<unknown> {
  const e = ctx.env;
  const token = await azureToken(ctx);
  const url = `https://management.azure.com/subscriptions/${e.AZURE_COST_SUBSCRIPTION_ID}/providers/Microsoft.CostManagement/query?api-version=2023-11-01`;
  const init: RequestInit = {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      type: 'ActualCost',
      timeframe: 'MonthToDate',
      dataset: {
        granularity: 'None',
        aggregation: { totalCost: { name: 'Cost', function: 'Sum' } },
        grouping: [{ type: 'Dimension', name: 'ServiceName' }],
      },
    }),
  };
  let answer = await get(ctx, url, init);
  // This API turns away quick repeats; one patient try is enough for a daily job.
  if (answer.status === 429 && !ctx.quick) {
    await new Promise((r) => setTimeout(r, 30_000));
    answer = await get(ctx, url, init);
  }
  if (answer.status !== 200) throw new ReadFailed(answer.status);
  return answer.body;
}

async function azure(ctx: Context): Promise<Row> {
  const base = { key: 'azure', name: 'Servers (Azure)' };
  const e = ctx.env;
  if (!ctx.azureCost && !(azureSignIn(e) && e.AZURE_COST_SUBSCRIPTION_ID)) {
    return { ...base, state: 'not_set_up', note: 'This server has no sign-in that may read costs.' };
  }
  const answer: any = await (ctx.azureCost ? ctx.azureCost() : azureQuery(ctx));
  const columns: string[] = (answer?.properties?.columns ?? []).map((c: { name: string }) => c.name);
  const rows: unknown[][] = answer?.properties?.rows;
  const at = (name: string) => columns.indexOf(name);
  if (!Array.isArray(rows) || at('Cost') < 0 || at('ServiceName') < 0 || at('Currency') < 0) throw new ReadFailed();
  if (rows.length === 0) return { ...base, state: 'working', note: 'Azure has no charges recorded for this month yet.', advice: 'none' };
  const currency = rows[0][at('Currency')] === 'USD' ? 'USD' : rows[0][at('Currency')] === 'INR' ? 'INR' : null;
  if (!currency) throw new ReadFailed();
  const parts = rows.map((r) => ({ name: String(r[at('ServiceName')]), amount: num(r[at('Cost')]) })).sort((a, b) => b.amount - a.amount);
  const spent = parts.reduce((n, p) => n + p.amount, 0);
  const period = calendarMonth(ctx.now);
  const expected = expectedByEnd(spent, period, ctx.now);
  return {
    ...base,
    state: 'working',
    left: 'billed each month, nothing to top up',
    spent: money(spent, currency),
    monthEnd: money(expected, currency),
    advice: 'none',
    note: `Biggest: ${parts.slice(0, 3).map((p) => `${p.name} ${money(p.amount, currency)}`).join(', ')}. Azure's figures run about a day behind.`,
    cost: { amount: expected, currency },
  };
}

async function cloudinary(ctx: Context): Promise<Row> {
  const base = { key: 'cloudinary', name: 'Pictures and video (Cloudinary)' };
  const { CLOUDINARY_CLOUD_NAME: cloud, CLOUDINARY_API_KEY: key, CLOUDINARY_API_SECRET: secret } = ctx.env;
  if (!cloud || !key || !secret) return { ...base, state: 'not_set_up', note: 'No key on this server.' };
  const usage = await json(ctx, `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloud)}/usage`, basic(key, secret));
  const free = String(usage.plan).toLowerCase() === 'free';
  const row: Row = {
    ...base,
    state: 'working',
    note: `${usage.plan} plan.`,
    ...(free ? { cost: { amount: 0, currency: 'USD' as const } } : {}),
  };
  if (!usage.credits) return row;
  const used = num(usage.credits.usage);
  const limit = num(usage.credits.limit);
  const left = Math.max(limit - used, 0);
  return {
    ...row,
    state: left <= 0 ? 'problem' : 'working',
    left: `${left.toFixed(1)} of ${limit} credits`,
    spent: `${used.toFixed(2)} credits in the last 30 days`,
    advice: left <= 0 ? 'now' : used / limit >= 0.8 ? 'soon' : 'fine',
  };
}

async function twoFactor(ctx: Context): Promise<Row> {
  const base = { key: 'twofactor', name: 'Sign-up text messages (2Factor)' };
  const key = ctx.env.TWOFACTOR_API_KEY;
  if (!key) return { ...base, state: 'not_set_up', note: 'The key is with the sign-up function only, so the balance cannot be read here.' };
  const body = await json(ctx, `https://2factor.in/API/V1/${encodeURIComponent(key)}/BAL/SMS`);
  if (body.Status !== 'Success') throw new ReadFailed();
  const left = num(body.Details);
  const week = await ctx.smsSince(new Date(ctx.now.getTime() - 7 * DAY_MS));
  const lasts = week ? left / (week / 7) : null;
  const low = ctx.plans.get('twofactor')?.low_mark ?? null;
  const fromSpeed = lasts === null ? null : advise({ left, lasts, resetsIn: null });
  const fromMark = low === null ? null : left < low ? 'soon' : 'fine';
  return {
    ...base,
    state: left <= 0 ? 'problem' : 'working',
    left: `${count(left)} messages`,
    lasts: lastsText(lasts, null, ctx.now),
    advice: left <= 0 ? 'now' : fromSpeed || fromMark ? worst(...[fromSpeed, fromMark].filter((a): a is Advice => a !== null)) : undefined,
    ...(week === null ? {} : { note: `${count(week)} codes asked for in the last 7 days.` }),
  };
}

async function resend(ctx: Context): Promise<Row> {
  const base = { key: 'resend', name: 'Email (Resend)' };
  const key = ctx.env.RESEND_API_KEY;
  if (!key) return { ...base, state: 'not_set_up', note: 'No key on this server.' };
  const { status, body } = await get(ctx, 'https://api.resend.com/domains', bearer(key));
  // A key that may only send is refused here by name, which still proves it is good.
  const answers = status === 200 || body?.name === 'restricted_api_key';
  if (!answers && (status === 401 || status === 403)) return { ...base, state: 'problem', note: 'Our key was refused.' };
  if (!answers) throw new ReadFailed(status);

  const plan = ctx.plans.get('resend');
  const period = plan?.renews_on ? billingPeriod(plan.renews_on, 'monthly', ctx.now) : calendarMonth(ctx.now);
  // "Today" at 9 in the morning is nearly empty, so the daily limit is held against the last 24 hours.
  let [month, lastDay] = await Promise.all([ctx.emailsSince(period.start), ctx.emailsSince(new Date(ctx.now.getTime() - DAY_MS))]);
  const row: Row = {
    ...base,
    state: ctx.vendorOn('vendor_resend') ? 'working' : 'off',
    note: "Counts this app's own emails only. Sign-in and password emails and the test server's are not in it, so the real number is higher.",
  };
  if (month === null || lastDay === null) return { ...row, state: 'could_not_check' };
  month += ctx.extraEmails ?? 0;
  lastDay += ctx.extraEmails ?? 0;
  const monthly = plan?.monthly_limit ?? null;
  const daily = plan?.daily_limit ?? null;
  const expected = expectedByEnd(month, period, ctx.now);
  const left = monthly === null ? null : Math.max(monthly - month, 0);
  const lasts = left === null ? null : lastsDays(left, month, period, ctx.now);
  const advices: Advice[] = [];
  if (left !== null) advices.push(advise({ left, limit: monthly, lasts, resetsIn: daysUntilEnd(period, ctx.now) }));
  if (daily !== null) advices.push(lastDay >= daily ? 'now' : lastDay >= daily * 0.8 ? 'soon' : 'fine');
  return {
    ...row,
    // The daily limit is the one that bites, so it is said first.
    left: [
      daily === null ? null : `${count(Math.max(daily - lastDay, 0))} of ${count(daily)} a day`,
      left === null ? null : `${count(left)} of ${count(monthly!)} this month`,
    ].filter(Boolean).join(', ') || undefined,
    spent: `${count(month)} emails`,
    monthEnd: `about ${count(expected)} emails`,
    lasts: left === 0 ? 'used up' : lastsText(lasts, period, ctx.now),
    advice: advices.length ? worst(...advices) : undefined,
    note: [
      daily !== null ? `${count(lastDay)} sent in the last 24 hours.` : null,
      monthly === null && daily === null ? 'The plan limit has not been entered.' : null,
      // Without a renewal date the month is the calendar's, which may not be theirs.
      `Month counted from ${shortDate(period.start)}.`,
      row.note,
    ].filter(Boolean).join(' '),
  };
}

/** A service with no balance to read: only whether it answers. */
async function answers(
  ctx: Context,
  row: { key: string; name: string; note?: string; advice?: Advice },
  url: string,
  init: RequestInit,
): Promise<Row> {
  const { status } = await get(ctx, url, init);
  if (status === 200) return { ...row, state: 'working' };
  if (status === 401 || status === 403) return { ...row, state: 'problem', note: 'Our key was refused.' };
  throw new ReadFailed(status);
}

/** For a service we have no key to ask: what its own status page says. */
async function statusPage(ctx: Context, row: { key: string; name: string }, host: string): Promise<Row> {
  const body = await json(ctx, `https://${host}/api/v2/status.json`);
  const fine = body.status?.indicator === 'none';
  return {
    ...row,
    state: fine ? 'working' : 'problem',
    note: fine ? 'From their status page. Our account there is not read.' : 'Their status page reports trouble.',
  };
}

async function supabase(ctx: Context): Promise<Row> {
  const row = { key: 'supabase', name: 'Database and sign-in (Supabase)' };
  const { NEXT_PUBLIC_SUPABASE_URL: url, NEXT_PUBLIC_SUPABASE_ANON_KEY: key } = ctx.env;
  if (!url || !key) return { ...row, state: 'not_set_up' };
  const [out, db] = await Promise.all([
    answers(ctx, row, `${url}/auth/v1/health`, { headers: { apikey: key } }),
    ctx.database?.() ?? null,
  ]);
  // Sign-in answering says nothing about the size, so that is said when it is missing.
  if (!db) return { ...out, note: [out.note, 'The database size could not be read.'].filter(Boolean).join(' ') };
  const limit = ctx.plans.get('supabase')?.storage_limit_mb ?? null;
  const full = limit === null ? null : db.size_mb / limit;
  return {
    ...out,
    state: full !== null && full >= 1 ? 'problem' : out.state,
    ...(limit === null ? {} : { left: `${count(Math.max(limit - db.size_mb, 0))} of ${count(limit)} MB of space` }),
    spent: `${count(db.size_mb)} MB stored`,
    // The same limits as the every-minute check (lib/watchdog/judge.ts).
    ...(full === null ? {} : { advice: full >= 0.95 ? 'now' as const : full >= 0.8 ? 'soon' as const : 'fine' as const }),
    note: [
      out.note,
      `${count(db.connections)} of ${count(db.connections_max)} connections in use.`,
      limit === null ? 'The space the plan allows has not been entered.' : null,
    ].filter(Boolean).join(' '),
  };
}

async function chat(ctx: Context): Promise<Row> {
  const row = { key: 'stream', name: 'Chat (Stream)' };
  if (!(ctx.env.STREAM_API_KEY || ctx.env.NEXT_PUBLIC_STREAM_API_KEY) || !ctx.env.STREAM_API_SECRET) return { ...row, state: 'not_set_up' };
  await ctx.chat();
  return { ...row, state: ctx.vendorOn('vendor_stream') ? 'working' : 'off' };
}

async function razorpay(ctx: Context): Promise<Row> {
  const row = { key: 'razorpay', name: 'Payments (Razorpay)', advice: 'none' as const, note: 'Takes a fee from each payment. Nothing to top up.' };
  const { RAZORPAY_KEY_ID: id, RAZORPAY_KEY_SECRET: secret } = ctx.env;
  if (!id || !secret) return { ...row, state: 'not_set_up', note: undefined };
  // Only the status is read; the order that comes back is thrown away.
  const out = await answers(ctx, row, 'https://api.razorpay.com/v1/orders?count=1', basic(id, secret));
  return ctx.vendorOn('vendor_razorpay') ? out : { ...out, state: 'off' };
}

async function sentry(ctx: Context): Promise<Row> {
  const row = { key: 'sentry', name: 'Error reports (Sentry)' };
  const { SENTRY_API_TOKEN: token, SENTRY_DSN: dsn, SENTRY_API_URL: override } = ctx.env;
  if (!token) return statusPage(ctx, row, 'status.sentry.io');
  const api = `${sentryApiBase(dsn, override)}/api/0/organizations/`;
  let org = ctx.env.SENTRY_ORG;
  if (!org) {
    // A key that sees one organisation needs no second setting.
    const all = await json(ctx, api, bearer(token));
    if (!Array.isArray(all) || all.length !== 1 || !all[0]?.slug) throw new ReadFailed();
    org = String(all[0].slug);
  }
  const plan = ctx.plans.get('sentry');
  const period = plan?.renews_on ? billingPeriod(plan.renews_on, 'monthly', ctx.now) : calendarMonth(ctx.now);
  const query = new URLSearchParams({
    groupBy: 'outcome', field: 'sum(quantity)', category: 'error', interval: '1d',
    start: period.start.toISOString(), end: ctx.now.toISOString(),
  });
  const body = await json(ctx, `${api}${encodeURIComponent(org)}/stats_v2/?${query}`, bearer(token));
  if (!Array.isArray(body.groups)) throw new ReadFailed();
  const accepted = body.groups.find((g: any) => g.by?.outcome === 'accepted');
  const used = accepted ? num(accepted.totals?.['sum(quantity)']) : 0;
  const limit = plan?.monthly_limit ?? null;
  const left = limit === null ? null : Math.max(limit - used, 0);
  const lasts = left === null ? null : lastsDays(left, used, period, ctx.now);
  return {
    ...row,
    state: 'working',
    left: left === null ? undefined : `${count(left)} of ${count(limit!)} reports`,
    spent: `${count(used)} reports`,
    monthEnd: `about ${count(expectedByEnd(used, period, ctx.now))} reports`,
    lasts: left === 0 ? 'used up' : lastsText(lasts, period, ctx.now),
    advice: left === null ? undefined : advise({ left, limit, lasts, resetsIn: daysUntilEnd(period, ctx.now) }),
    ...(limit === null ? { note: 'The plan limit has not been entered.' } : {}),
  };
}

async function posthog(ctx: Context): Promise<Row> {
  const row = { key: 'posthog', name: 'Visitor numbers (PostHog)' };
  const { POSTHOG_PERSONAL_API_KEY: key, POSTHOG_PROJECT_ID: project, NEXT_PUBLIC_POSTHOG_HOST: host, POSTHOG_API_URL: override } = ctx.env;
  if (!key || !project) return { ...row, state: 'not_set_up', note: 'No key that may ask it anything.' };
  return answers(ctx, row, `${posthogApiBase(host, override)}/api/projects/${encodeURIComponent(project)}/`, bearer(key));
}

async function expo(ctx: Context): Promise<Row> {
  const row = await statusPage(ctx, { key: 'expo', name: 'App updates and phone alerts (Expo)' }, 'status.expo.dev');
  return ctx.vendorOn('vendor_expo_push') ? row : { ...row, state: 'off' };
}

/** The plan the owner typed in: price, renewal date, and what that adds to the month. */
export function withPlan(row: Row, plan: Plan | undefined, now: Date): Row {
  if (!plan?.renews_on && plan?.price == null) return row;
  const cycle = plan.cycle ?? 'monthly';
  const next = plan.renews_on ? nextRenewal(plan.renews_on, cycle, now) : null;
  const days = next ? Math.round((next.getTime() - todayIst(now).getTime()) / DAY_MS) : null;
  const price = plan.price != null && plan.currency ? money(plan.price, plan.currency) : null;
  const free = price !== null && plan.price === 0;
  const words = [
    free ? (row.note?.includes('Free plan') ? null : 'free plan') : price ? `${price} ${cycle === 'yearly' ? 'a year' : 'a month'}` : null,
    next ? `${free ? 'resets' : 'renews'} ${shortDate(next)}${days === 0 ? ' (today)' : days === 1 ? ' (tomorrow)' : ` (in ${days} days)`}` : null,
  ].filter(Boolean).join(', ');
  const month = calendarMonth(todayIst(now));
  // A yearly price belongs to the month it is paid in.
  const due = price && (cycle === 'monthly' || (next !== null && next < month.end));
  return {
    ...row,
    note: [row.note, words ? `${words[0].toUpperCase()}${words.slice(1)}.` : null].filter(Boolean).join(' '),
    ...(due && !row.cost ? { cost: { amount: plan.price!, currency: plan.currency! } } : {}),
  };
}

/** One reading, with how long it took. A failure is "could not check" and says no more. */
export async function timed(key: string, name: string, read: () => Promise<Row>): Promise<Row> {
  const started = Date.now();
  let row: Row;
  try {
    row = await read();
  } catch {
    row = { key, name, state: 'could_not_check' };
  }
  return { ...row, ms: Date.now() - started };
}

/** Every service, in the order the card shows them. One failing does not stop the rest. */
export async function readServices(ctx: Context): Promise<Row[]> {
  const readers: [string, string, () => Promise<Row>][] = [
    ['apify', 'Instagram checks (Apify)', () => apify(ctx)],
    ['azure', 'Servers (Azure)', () => azure(ctx)],
    ['supabase', 'Database and sign-in (Supabase)', () => supabase(ctx)],
    ['cloudinary', 'Pictures and video (Cloudinary)', () => cloudinary(ctx)],
    ['resend', 'Email (Resend)', () => resend(ctx)],
    ['twofactor', 'Sign-up text messages (2Factor)', () => twoFactor(ctx)],
    ['stream', 'Chat (Stream)', () => chat(ctx)],
    ['razorpay', 'Payments (Razorpay)', () => razorpay(ctx)],
    ['sentry', 'Error reports (Sentry)', () => sentry(ctx)],
    ['posthog', 'Visitor numbers (PostHog)', () => posthog(ctx)],
    ['expo', 'App updates and phone alerts (Expo)', () => expo(ctx)],
  ];
  return Promise.all(
    readers.map(async ([key, name, read]) => {
      const row = await timed(key, name, read);
      try {
        return withPlan(row, ctx.plans.get(key), ctx.now);
      } catch {
        return row;
      }
    }),
  );
}

