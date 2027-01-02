import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Pro at a special price for a year (migration 280): every way to pay asks the
 * database what this person pays and for how long, and gives exactly that. The
 * limit itself and two people paying at once are tested on a real database, in
 * supabase/tests/pro_year_offer_test.sql and pro_year_offer_race.sh.
 */
type Row = Record<string, any>;
const db: Record<string, Row[]> = {};
const caller = { id: 'asha', role: 'influencer' };
const OFFER = { paise: 99900, currency: 'INR', days: 365, offer: true, order_id: null as string | null };
const NORMAL = { paise: 99900, currency: 'INR', days: 30, offer: false, order_id: null as string | null };
let rpcs: Record<string, (args: Row) => { data?: any; error?: any }> = {};
const rpc = vi.fn(async (fn: string, args: Row) => ({ data: null, error: null, ...(rpcs[fn]?.(args) ?? {}) }));
const createRazorpayOrder = vi.fn(async (o: Row) => ({ id: `order_${createRazorpayOrder.mock.calls.length}`, amount: o.amount, currency: o.currency, status: 'created' }));
const ent = { tier: 'free', billingApplies: true, subscriptionsEnabled: true, price: { paise: 99900, currency: 'INR' } };

function table(name: string) {
  const filters: ((r: Row) => boolean)[] = [];
  let patch: Row | null = null;
  let gone = false;
  let added: Row | null = null;
  const run = () => {
    if (added) return [added];
    const rows = (db[name] ?? []).filter((r) => filters.every((f) => f(r)));
    if (patch) rows.forEach((r) => Object.assign(r, patch));
    if (gone) db[name] = db[name].filter((r) => !rows.includes(r));
    return rows.map((r) => ({ ...r }));
  };
  const add = (f: (r: Row) => boolean) => { filters.push(f); return q; };
  const q: any = {
    select: () => q, order: () => q, limit: () => q,
    eq: (k: string, v: unknown) => add((r) => r[k] === v),
    in: (k: string, v: unknown[]) => add((r) => v.includes(r[k])),
    is: (k: string, v: unknown) => add((r) => (r[k] ?? null) === v),
    update: (p: Row) => { patch = p; return q; },
    delete: () => { gone = true; return q; },
    insert: (p: Row) => { added = { id: 'req-1', status: 'pending', ...p }; (db[name] ??= []).push(added); return q; },
    upsert: async (p: Row) => { db[name] = [p]; return { error: null }; },
    maybeSingle: async () => ({ data: run()[0] ?? null, error: null }),
    single: async () => ({ data: run()[0] ?? null, error: null }),
    then: (ok: (v: unknown) => unknown) => { const data = run(); return ok({ data, count: data.length, error: null }); },
  };
  return q;
}
const client = {
  auth: {
    getUser: async () => ({ data: { user: { id: caller.id, email: 'x@test.com' } }, error: null }),
    getClaims: async () => ({ data: { claims: { sub: caller.id, role: 'authenticated', email: 'x@test.com' } }, error: null }),
  },
  from: table, rpc,
};
vi.mock('@supabase/supabase-js', () => ({ createClient: () => client }));
vi.mock('@/lib/notify', () => ({ notifyUser: vi.fn(async () => true) }));
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
vi.mock('@/lib/observability', () => ({ captureException: vi.fn() }));
vi.mock('@/lib/rate-limit', () => ({ enforceRateLimit: async () => null }));
vi.mock('@/lib/entitlements', () => ({ subscriptionsEnabled: () => true, resolveEntitlements: async () => ent, invalidateEntitlements: vi.fn() }));
vi.mock('@/lib/payments/razorpay', () => ({ isRazorpayConfigured: () => true, razorpayPublicKeyId: () => 'rzp_test_x', createRazorpayOrder }));

process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://x.supabase.co';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'service';

const { __resetIdentityCache } = await import('@/lib/api');
const { handleSubscriptionEvent } = await import('@/lib/payments/subscription');
const checkout = await import('@/app/api/billing/checkout/route');
const plan = await import('@/app/api/billing/entitlements/route');
const ask = await import('@/app/api/billing/requests/route');
const requests = await import('@/app/api/admin/subscriptions/requests/route');
const settings = await import('@/app/api/admin/subscriptions/offer/route');
const { gstLine, periodLength, periodWord, proTerms } = await import('@influnet/core');

const call = async (fn: (r: Request) => Promise<Response>, body?: unknown, method = 'POST') => {
  const res = await fn(new Request('https://app.test/api/admin/subscriptions/x', {
    method, headers: { Authorization: 'Bearer t', host: 'app.test' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }));
  return { status: res.status, body: await res.json() };
};
const argsOf = (fn: string) => rpc.mock.calls.filter(([n]) => n === fn).map(([, a]) => a);
const daysFromNow = (iso: string) => Math.round((Date.parse(iso) - Date.now()) / 86_400_000);

beforeEach(() => {
  vi.clearAllMocks();
  __resetIdentityCache();
  Object.assign(caller, { id: 'asha', role: 'influencer' });
  ent.tier = 'free';
  rpcs = { pro_terms_for: () => ({ data: OFFER }), apply_billing_event: () => ({ data: { applied: true } }) };
  for (const k of Object.keys(db)) delete db[k];
  db.profiles = [
    { id: 'asha', role: 'influencer', name: 'Asha Rao' },
    { id: 'admin-1', role: 'admin', name: 'Admin', is_super_admin: false },
    { id: 'boss', role: 'admin', name: 'Boss', is_super_admin: true },
  ];
  db.admin_members = [{ user_id: 'admin-1', tier: 'admin', permissions: { subscribers: 'manage' }, hidden_fields: [], disabled_at: null }];
  db.billing_settings = [{ pro_price_paise: 99900, pro_period_days: 30 }];
  db.pro_payment_details = [{ upi_id: 'influnet@okbank', payee_name: 'Influnet', bank_details: null }];
});

describe('what the screens are told', () => {
  it('has the offer, and never how many are left', async () => {
    const { body } = await call(plan.GET, undefined, 'GET');
    expect(body.offer).toEqual({ paise: 99900, currency: 'INR', days: 365 });
    expect(JSON.stringify(body)).not.toMatch(/max_customers|held|1000/);
  });
  it('has none when it is over, on Pro already, or when it cannot be read', async () => {
    rpcs.pro_terms_for = () => ({ data: NORMAL });
    expect((await call(plan.GET, undefined, 'GET')).body.offer).toBeNull();
    rpcs.pro_terms_for = () => ({ data: null, error: { message: 'down' } });
    expect(await call(plan.GET, undefined, 'GET')).toMatchObject({ status: 200, body: { tier: 'free', offer: null } });
    ent.tier = 'pro';
    rpcs.pro_terms_for = () => ({ data: OFFER });
    expect((await call(plan.GET, undefined, 'GET')).body.offer).toBeNull();
  });
  it('has the GST in every price, and says how much it is', async () => {
    rpcs.pro_terms_for = () => ({ data: { ...OFFER, paise: 117882, gst_paise: 17982, normal_paise: 117882, normal_gst_paise: 17982 } });
    const { body } = await call(plan.GET, undefined, 'GET');
    expect(body.offer).toEqual({ paise: 117882, currency: 'INR', days: 365, gstPaise: 17982 });
    expect(body.price).toEqual({ paise: 117882, currency: 'INR', gstPaise: 17982 });
    expect(gstLine(body.offer)).toBe('₹999 + 18% GST = ₹1,178.82');
    expect(gstLine({ paise: 99900, currency: 'INR' })).toBeNull();
    // What the screen shows is what the payment page charges.
    expect(await call(checkout.POST, { shown: { paise: body.offer.paise, days: 365 } })).toMatchObject({ status: 200, body: { amount: 117882 } });
    // An app that still shows 999 is told, never charged something else.
    expect(await call(checkout.POST, { shown: { paise: 99900, days: 365 } })).toMatchObject({ status: 409, body: { code: 'price_changed', paise: 117882 } });
  });
  it('says lengths in words', () => {
    expect([30, 365, 366, 45].map(periodWord)).toEqual(['month', 'year', 'year', '45 days']);
    expect([30, 365].map(periodLength)).toEqual(['30 days', '1 year']);
    expect(proTerms({ price: { paise: 5, currency: 'INR' } })).toEqual({ paise: 5, currency: 'INR', days: 30 });
  });
});

describe('opening a payment', () => {
  it('writes the price and the days on the order', async () => {
    const { body } = await call(checkout.POST, { shown: { paise: 99900, days: 365 } });
    expect(body).toMatchObject({ orderId: 'order_1', amount: 99900, days: 365 });
    expect(createRazorpayOrder.mock.calls[0][0]).toMatchObject({ amount: 99900, notes: { user_id: 'asha', price_paise: '99900', period_days: '365', offer: '1' } });
    expect(argsOf('record_pro_order')[0]).toMatchObject({ p_order_id: 'order_1', p_amount: 99900, p_period_days: 365, p_offer: true });
  });
  it('never takes the price or the days from the request', async () => {
    expect(await call(checkout.POST, { shown: { paise: 100, days: 3650 }, amount: 100, days: 3650 })).toMatchObject({ status: 409, body: { code: 'price_changed', paise: 99900, days: 365 } });
    expect(createRazorpayOrder).not.toHaveBeenCalled();
    // An older app says nothing, and gets what the server says.
    expect((await call(checkout.POST)).body).toMatchObject({ amount: 99900, days: 365 });
  });
  it('gives back the order they already have instead of a second one', async () => {
    rpcs.pro_terms_for = () => ({ data: { ...OFFER, order_id: 'order_open' } });
    expect((await call(checkout.POST)).body.orderId).toBe('order_open');
    expect(createRazorpayOrder).not.toHaveBeenCalled();
  });
  it('losing the last place: asks again, or an older app pays the normal price', async () => {
    let over = false;
    rpcs.pro_terms_for = () => ({ data: over ? NORMAL : OFFER });
    rpcs.record_pro_order = (a) => (a.p_offer ? ((over = true), { error: { message: 'offer_over' } }) : {});
    expect(await call(checkout.POST, { shown: { paise: 99900, days: 365 } })).toMatchObject({ status: 409, body: { code: 'price_changed', days: 30 } });
    over = false;
    expect((await call(checkout.POST)).body).toMatchObject({ amount: 99900, days: 30 });
  });
  it('opens nothing at the offer when it could not be counted', async () => {
    rpcs.record_pro_order = () => ({ error: { message: 'down' } });
    expect((await call(checkout.POST)).status).toBe(500);
    rpcs.pro_terms_for = () => ({ data: NORMAL });
    expect((await call(checkout.POST)).status).toBe(200);
  });
});

describe('the payment arrives', () => {
  const event = (over: Row = {}, type = 'payment.captured') => ({
    id: `evt_${Math.random()}`, event: type, created_at: Math.floor(Date.now() / 1000),
    payload: { payment: { entity: { id: 'pay_1', order_id: 'order_1', amount: 99900, currency: 'INR', notes: { purpose: 'pro_subscription', user_id: 'asha' }, ...over } } },
  });
  const order = (o: Row) => { db.pro_orders = [{ razorpay_order_id: 'order_1', amount_paise: 99900, period_days: 365, offer: true, ...o }]; };

  it('gives the days on the order: a year for the offer, 30 otherwise', async () => {
    order({});
    expect((await handleSubscriptionEvent(client as any, event())).handled).toBe(true);
    order({ period_days: 30, offer: false });
    await handleSubscriptionEvent(client as any, event());
    expect(argsOf('apply_billing_event').map((a) => daysFromNow(a.p_period_end))).toEqual([365, 30]);
    expect(argsOf('settle_pro_order')[0]).toMatchObject({ p_status: 'paid', p_period_days: 365, p_offer: true });
  });
  it('does not believe days or a price in the payment notes, which a browser can write', async () => {
    db.pro_orders = [];
    await handleSubscriptionEvent(client as any, event({ notes: { purpose: 'pro_subscription', user_id: 'asha', period_days: '731', price_paise: '1' } }));
    expect(daysFromNow(argsOf('apply_billing_event')[0].p_period_end)).toBe(30);
  });
  it('keeps the price they were shown when it changes before the money arrives', async () => {
    order({ amount_paise: 49900 });
    db.billing_settings[0].pro_price_paise = 199900;
    expect((await handleSubscriptionEvent(client as any, event({ amount: 49900 }))).handled).toBe(true);
  });
  it('refuses less than the order, and does not write it down as paid', async () => {
    order({});
    expect(await handleSubscriptionEvent(client as any, event({ amount: 100 }))).toMatchObject({ handled: false, reason: 'underpaid' });
    expect(argsOf('settle_pro_order')[0]).toMatchObject({ p_status: 'failed', p_reason: 'Paid 100 paise of 99900' });
    expect(argsOf('apply_billing_event')[0]).toMatchObject({ p_tier: 'free', p_period_end: null });
  });
});

describe('paying the team', () => {
  it('a request gets the offer, also from an older app', async () => {
    rpcs.claim_pro_offer = () => ({ data: { paise: 99900, days: 365, months: 12 } });
    for (const body of [{ offer: true }, { months: 1 }]) {
      expect(await call(ask.POST, body)).toMatchObject({ status: 201, body: { request: { months: 12 } } });
    }
    expect((await call(ask.POST, { months: 24 })).body.request.months).toBe(24);
  });
  it('says so when it is over, and leaves no request behind', async () => {
    rpcs.claim_pro_offer = () => ({ error: { message: 'offer_over' } });
    expect(await call(ask.POST, { offer: true })).toMatchObject({ status: 409, body: { code: 'price_changed' } });
    expect(db.subscription_requests.map((r) => r.id)).toEqual([ID]); // the one that was there before
    expect((await call(ask.POST, { months: 3 })).body.request.months).toBe(3);
  });

  const ID = '11111111-1111-4111-8111-111111111111';
  const patch = (body: Row) => call(requests.PATCH, { id: ID, ...body }, 'PATCH');
  const row = () => db.subscription_requests[0];
  beforeEach(() => {
    db.subscription_requests = [{ id: ID, user_id: 'asha', months: 1, status: 'pending', pay_token: null, receipt_at: null, offer_paise: null }];
    rpcs.claim_pro_offer = () => { Object.assign(row(), { months: 12, offer_paise: 99900, offer_days: 365 }); return { data: { paise: 99900, days: 365, months: 12 } }; };
    rpcs.approve_subscription_request = () => ({ data: { ends_at: '2027-12-31T00:00:00Z', payment_id: 'p1' } });
  });

  it('the card carries the offer price, whatever amount was typed', async () => {
    caller.id = 'admin-1';
    expect((await patch({ action: 'send_card', amount_paise: 5000, offer: true })).status).toBe(200);
    expect(row()).toMatchObject({ amount_paise: 99900, months: 12, offer_paise: 99900 });
  });
  it('a normal plan takes the offer off again', async () => {
    caller.id = 'admin-1';
    Object.assign(row(), { months: 12, offer_paise: 99900, offer_days: 365 });
    await patch({ action: 'send_card', amount_paise: 299700, months: 3, offer: false });
    expect(row()).toMatchObject({ amount_paise: 299700, months: 3, offer_paise: null, offer_days: null });
  });
  it('a console page from before the offer does not drop it', async () => {
    caller.id = 'admin-1';
    Object.assign(row(), { months: 12, offer_paise: 99900, offer_days: 365 });
    await patch({ action: 'send_card', amount_paise: 99900, months: 12 });
    expect(row().offer_paise).toBe(99900);
  });
  it('approving can use the offer, and refuses when it is over', async () => {
    caller.id = 'admin-1';
    expect((await patch({ action: 'approve', amount_paise: 99900, offer: true })).status).toBe(200);
    rpcs.claim_pro_offer = () => ({ error: { message: 'offer_over' } });
    row().status = 'pending';
    rpc.mockClear();
    expect((await patch({ action: 'approve', amount_paise: 99900, offer: true })).status).toBe(409);
    expect(argsOf('approve_subscription_request')).toEqual([]);
  });
});

describe('the settings', () => {
  const next = { enabled: true, price_paise: 99900, period_days: 365, max_customers: 1000, ends_at: null };
  const put = (o: Row = {}) => call(settings.PUT, { ...next, ...o }, 'PUT');
  beforeEach(() => { db.pro_offer = [{ enabled: false, price_paise: 99900, period_days: 365, max_customers: 1000, ends_at: null }]; });

  it('only a super admin changes them, and it is written down', async () => {
    caller.id = 'admin-1';
    expect((await put()).status).toBe(403);
    expect(db.pro_offer[0].enabled).toBe(false);
    __resetIdentityCache();
    caller.id = 'boss';
    expect((await put({ max_customers: 2000 })).status).toBe(200);
    expect(db.pro_offer[0]).toMatchObject({ enabled: true, max_customers: 2000, updated_by: 'boss' });
    expect(db.admin_audit_log.at(-1)).toMatchObject({ action: 'pro_offer_updated' });
  });
  it('refuses an offer worse than the normal price, and a date that has passed', async () => {
    caller.id = 'boss';
    for (const bad of [{ price_paise: 100000 }, { period_days: 7 }, { ends_at: '2020-01-01T00:00:00Z' }, { max_customers: 0 }]) {
      expect((await put(bad)).status).toBe(400);
    }
    expect(db.pro_offer[0].enabled).toBe(false);
  });
});
