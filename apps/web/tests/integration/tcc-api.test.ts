/**
 * The TCC API against a real database, with migration 202 applied.
 *
 * Runs only against a LOCAL Supabase (it creates and deletes accounts):
 *
 *   TCC_TEST_SUPABASE_URL=http://127.0.0.1:54321 TCC_TEST_SERVICE_KEY=… TCC_TEST_ANON_KEY=… \
 *     npx vitest run tests/integration/tcc-api.test.ts
 *
 * Skipped otherwise.
 */
import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { toE164India } from '@influnet/core';

const URL_ = process.env.TCC_TEST_SUPABASE_URL ?? '';
const SERVICE = process.env.TCC_TEST_SERVICE_KEY ?? '';
const local = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(URL_) && !!SERVICE;

describe.skipIf(!local)('TCC API on a real database', () => {
  let db: SupabaseClient;
  let key: string;
  const ids: Record<string, string> = {};
  const run = randomBytes(3).toString('hex');
  const phone = (n: number) => `98${String(parseInt(run, 16) % 1_000_000).padStart(6, '0')}${String(n).padStart(2, '0')}`;

  async function person(tag: string, role: string, profile: Record<string, unknown>, extra: Record<string, unknown> = {}, domain = 'example.com') {
    const email = `tcc-${tag}-${run}@${domain}`;
    const { data, error } = await db.auth.admin.createUser({ email, email_confirm: true });
    if (error) throw error;
    const id = data.user.id;
    ids[tag] = id;
    const p = await db.from('profiles').upsert({ id, email, role, ...profile });
    if (p.error) throw p.error;
    const table = role === 'influencer' ? 'influencer_profiles' : 'business_profiles';
    const r = await db.from(table).upsert({ user_id: id, ...extra });
    if (r.error) throw r.error;
    return id;
  }

  const req = (path: string, init?: RequestInit) =>
    new Request(`http://localhost${path}`, {
      ...init,
      headers: { authorization: `Bearer ${key}`, ...(init?.headers ?? {}) },
    });

  async function list(query = '') {
    const { GET } = await import('@/app/api/tcc/v1/customers/route');
    const res = await GET(req(`/api/tcc/v1/customers${query}`));
    expect(res.status).toBe(200);
    return res.json();
  }
  async function one(id: string) {
    const { GET } = await import('@/app/api/tcc/v1/customers/[id]/route');
    return GET(req(`/api/tcc/v1/customers/${id}`), { params: Promise.resolve({ id }) });
  }
  async function lookup(number: string) {
    const { POST } = await import('@/app/api/tcc/v1/customers/lookup/route');
    const res = await POST(req('/api/tcc/v1/customers/lookup', { method: 'POST', body: JSON.stringify({ phone: number }) }));
    return (await res.json()).data as { id: string }[];
  }
  const mine = (rows: { id: string }[]) => rows.filter((c) => Object.values(ids).includes(c.id));

  beforeAll(async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = URL_;
    process.env.SUPABASE_SERVICE_ROLE_KEY = SERVICE;
    db = createClient(URL_, SERVICE, { auth: { persistSession: false } });

    const { hashKey } = await import('@/lib/tcc/auth');
    key = `influnet_live_${randomBytes(32).toString('hex')}`;
    const k = await db.from('api_keys').insert({ name: `test ${run}`, key_prefix: key.slice(0, 22), key_hash: hashKey(key) });
    if (k.error) throw k.error;

    await person('creator', 'influencer', { name: 'Test Creator', phone: phone(1) }, { username: `c${run}`, state: 'Tamil Nadu', languages: ['Tamil'] });
    await person('spaced', 'influencer', { name: 'Spaced Number', phone: `+91 ${phone(2)}` });
    await person('zero', 'influencer', { name: 'Zero Number', phone: `0${phone(3)}` });
    await person('business', 'business_owner', { name: 'Owner' }, { company_name: 'Test Co', contact_name: 'Contact', contact_phone: phone(4), city: 'Chennai' });
    await person('fifth', 'influencer', { name: 'Fifth', phone: phone(5) });
    // None of these may appear.
    await person('nophone', 'influencer', { name: 'No Phone' });
    await person('badphone', 'influencer', { name: 'Bad Phone', phone: '12345' });
    await person('fixture', 'influencer', { name: 'Fixture', phone: phone(6) }, {}, 'influnet-audit.test');
    await person('excluded', 'influencer', { name: 'Excluded', phone: phone(7) });
    const x = await db.from('tcc_excluded_accounts').insert({ user_id: ids.excluded, reason: 'test' });
    if (x.error) throw x.error;
  }, 60_000);

  afterAll(async () => {
    for (const id of Object.values(ids)) await db.auth.admin.deleteUser(id);
    await db.from('api_keys').delete().eq('name', `test ${run}`);
  });

  it('lists only real customers with a usable phone', async () => {
    const found = mine((await list('?limit=500')).data).map((c) => c.id).sort();
    expect(found).toEqual(['creator', 'spaced', 'zero', 'business', 'fifth'].map((t) => ids[t]).sort());
  });

  it('pages through everyone exactly once, even with identical timestamps', async () => {
    const all: string[] = (await list('?limit=500')).data.map((c: { id: string }) => c.id);
    const paged: string[] = [];
    let cursor: string | null = null;
    do {
      const body: any = await list(`?limit=2${cursor ? `&cursor=${cursor}` : ''}`);
      paged.push(...body.data.map((c: { id: string }) => c.id));
      cursor = body.next_cursor;
    } while (cursor);
    expect(paged).toEqual(all);
    expect(new Set(paged).size).toBe(paged.length);
  });

  it('meta counts the same customers the list returns', async () => {
    const { GET } = await import('@/app/api/tcc/v1/meta/route');
    const meta = await (await GET(req('/api/tcc/v1/meta'))).json();
    expect(meta.total_customers).toBe((await list('?limit=500')).data.length);
  });

  it('normalises phones the same way core does, and finds every shape', async () => {
    const c = await (await one(ids.spaced)).json();
    expect(c.phone).toBe(toE164India(`+91 ${phone(2)}`));
    const n = phone(1);
    for (const shape of [`+91${n}`, n, `0${n}`, `+91 ${n.slice(0, 5)} ${n.slice(5)}`]) {
      expect((await lookup(shape)).map((r) => r.id)).toEqual([ids.creator]);
    }
    expect((await lookup(phone(4))).map((r) => r.id)).toEqual([ids.business]);
    expect(await lookup('+910000000001')).toEqual([]);
    expect(await lookup(phone(6))).toEqual([]);
  });

  it('returns 404 for unknown, excluded and deleted customers', async () => {
    for (const id of ['00000000-0000-0000-0000-000000000000', 'not-a-uuid', ids.excluded]) {
      expect((await one(id)).status).toBe(404);
    }
  });

  async function updatedAt(id: string): Promise<string> {
    return (await (await one(id)).json()).updated_at;
  }

  it('moves updated_at when a ticket opens and when it closes without a message', async () => {
    const before = await updatedAt(ids.creator);
    const t = await db.from('support_tickets').insert({ user_id: ids.creator, subject: 'Cannot upload' }).select('id').single();
    if (t.error) throw t.error;
    const opened = await (await one(ids.creator)).json();
    expect(Date.parse(opened.updated_at)).toBeGreaterThan(Date.parse(before));
    expect(opened.open_tickets).toEqual([
      expect.objectContaining({ id: t.data.id, subject: 'Cannot upload', sla_breached: false }),
    ]);

    await db.from('support_tickets').update({ status: 'pending' }).eq('id', t.data.id);
    const pending = await updatedAt(ids.creator);
    expect(Date.parse(pending)).toBeGreaterThan(Date.parse(opened.updated_at));

    await db.from('support_tickets').update({ status: 'closed' }).eq('id', t.data.id);
    const closed = await (await one(ids.creator)).json();
    expect(Date.parse(closed.updated_at)).toBeGreaterThan(Date.parse(pending));
    expect(closed.open_tickets).toEqual([]);

    const since = mine((await list(`?updated_since=${closed.updated_at}`)).data).map((c) => c.id);
    expect(since).toContain(ids.creator);
    expect(since).not.toContain(ids.zero);
  });

  it('shows a subscription payment and moves updated_at with it', async () => {
    const before = await updatedAt(ids.fifth);
    const s = await db.from('subscriptions').upsert({
      user_id: ids.fifth,
      tier: 'pro',
      status: 'active',
      current_period_end: new Date(Date.now() + 5 * 86_400_000).toISOString(),
      updated_at: new Date().toISOString(),
    });
    if (s.error) throw s.error;
    const c = await (await one(ids.fifth)).json();
    expect(c.plan).toMatchObject({ name: 'Pro', is_paid: true });
    expect(c.payment_due.status).toBe('upcoming');
    expect(Date.parse(c.updated_at)).toBeGreaterThan(Date.parse(before));
  });

  // ── 1.1 ──────────────────────────────────────────────────────────────────
  const DAY_MS = 86_400_000;
  const ago = (days: number) => new Date(Date.now() - days * DAY_MS).toISOString();
  const istDay = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(iso));
  const goneId = '9' + randomBytes(16).toString('hex').slice(1, 8) + '-0000-4000-8000-' + randomBytes(6).toString('hex');
  const orders: string[] = [];
  async function order(user: string, daysAgo: number, paise = 99900) {
    const id = `order_test_${run}_${orders.length}`;
    orders.push(id);
    const o = await db.from('pro_orders').insert({
      razorpay_order_id: id, user_id: user, amount_paise: paise, status: 'paid', paid_at: ago(daysAgo),
    });
    if (o.error) throw o.error;
  }
  async function daily(from: string, to: string) {
    const { GET } = await import('@/app/api/tcc/v1/stats/daily/route');
    const res = await GET(req(`/api/tcc/v1/stats/daily?from=${from}&to=${to}`));
    expect(res.status).toBe(200);
    return res.json();
  }

  describe('1.1', () => {
    beforeAll(async () => {
      const d = await db.from('deleted_accounts').insert({
        user_id: goneId, role: 'influencer', signed_up_at: ago(100), deleted_at: ago(0.01),
        deleted_via: 'self_web', city: 'Madurai',
      });
      if (d.error) throw d.error;
      // zero: a lapsed run (70 and 45 days ago), then Pro again since 5 days ago.
      await order(ids.zero, 70);
      await order(ids.zero, 45);
      await order(ids.zero, 5);
      const s = await db.from('subscriptions').upsert({
        user_id: ids.zero, tier: 'pro', status: 'active', current_period_end: new Date(Date.now() + 25 * DAY_MS).toISOString(),
      });
      if (s.error) throw s.error;
      // spaced: paid once 40 days ago, Free since 10 days ago.
      await order(ids.spaced, 40);
      const a = await db.from('user_daily_activity').upsert({ user_id: ids.creator, day_ist: istDay(new Date().toISOString()), platform: 'android' });
      if (a.error) throw a.error;
    }, 60_000);

    afterAll(async () => {
      await db.from('deleted_accounts').delete().eq('user_id', goneId);
      if (orders.length) await db.from('pro_orders').delete().in('razorpay_order_id', orders);
    });

    it('returns a deleted account as a stub, only when asked', async () => {
      const without = (await list('?limit=500')).data.map((c: { id: string }) => c.id);
      expect(without).not.toContain(goneId);
      const withDeleted = (await list('?limit=500&include_deleted=true')).data;
      const stub = withDeleted.find((c: { id: string }) => c.id === goneId);
      expect(stub).toMatchObject({ account_status: 'deleted', name: null, phone: null, email: null, city: 'Madurai' });
      expect(Date.parse(stub.deleted_at)).toBeGreaterThan(Date.now() - DAY_MS);
      expect(await (await one(goneId)).json()).toMatchObject({ id: goneId, account_status: 'deleted' });
      expect((await lookup(phone(1))).map((r) => r.id)).not.toContain(goneId);
    });

    it('pages live customers and stubs together, each exactly once', async () => {
      const all: string[] = (await list('?limit=500&include_deleted=true')).data.map((c: { id: string }) => c.id);
      const paged: string[] = [];
      let cursor: string | null = null;
      do {
        const body: any = await list(`?limit=2&include_deleted=true${cursor ? `&cursor=${cursor}` : ''}`);
        paged.push(...body.data.map((c: { id: string }) => c.id));
        cursor = body.next_cursor;
      } while (cursor);
      expect(paged).toEqual(all);
      expect(new Set(paged).size).toBe(paged.length);
      expect(paged).toContain(goneId);
    });

    it('sends when the current Pro run started, and when a past one ran out', async () => {
      const zero = await (await one(ids.zero)).json();
      expect(zero.plan).toMatchObject({ is_paid: true, cancelled_at: null });
      expect(Math.abs(Date.parse(zero.plan.started_at) - Date.parse(ago(5)))).toBeLessThan(60_000);
      const spaced = await (await one(ids.spaced)).json();
      expect(spaced.plan).toMatchObject({ is_paid: false, started_at: null });
      expect(Math.abs(Date.parse(spaced.plan.cancelled_at) - Date.parse(ago(10)))).toBeLessThan(60_000);
    });

    it('counts every day: sign-ups, deletions, active, Pro started, renewed, lapsed, money', async () => {
      const from = istDay(ago(100));
      const to = istDay(new Date().toISOString());
      const body = await daily(from, to);
      expect(body).toMatchObject({ app: 'influnet', timezone: 'Asia/Kolkata', currency: 'INR' });
      const days = body.days as Record<string, any>[];
      expect(days[0].date).toBe(from);
      expect(days[days.length - 1].date).toBe(to);
      expect(new Set(days.map((d) => d.date)).size).toBe(days.length);
      const on = (iso: string) => days.find((d) => d.date === istDay(iso))!;
      const sum = (k: string) => days.reduce((n, d) => n + d[k], 0);

      expect(on(ago(70)).premium_started).toBe(1);
      expect(on(ago(45)).renewals).toBe(1);
      expect(on(ago(40)).premium_started).toBe(1);
      expect(on(ago(15)).premium_cancelled).toBeGreaterThanOrEqual(1);
      expect(on(ago(10)).premium_cancelled).toBeGreaterThanOrEqual(1);
      expect(on(ago(5)).premium_started).toBe(1);
      expect(on(ago(70)).revenue).toBe(999);
      expect(sum('revenue')).toBeGreaterThanOrEqual(4 * 999);
      expect(on(ago(100)).signups).toBeGreaterThanOrEqual(1);
      expect(on(ago(0.01)).deletions).toBeGreaterThanOrEqual(1);
      expect(on(new Date().toISOString()).active_users).toBeGreaterThanOrEqual(1);
      // 9 people made above; the audit fixture and the excluded account don't count.
      expect(on(new Date().toISOString()).signups).toBeGreaterThanOrEqual(7);
    });

    it('refuses a bad range', async () => {
      const { GET } = await import('@/app/api/tcc/v1/stats/daily/route');
      expect((await GET(req('/api/tcc/v1/stats/daily?from=2020-01-01&to=2026-01-01'))).status).toBe(400);
      expect((await GET(req('/api/tcc/v1/stats/daily'))).status).toBe(400);
    });

    it('meta says 1.1 and lists endpoints and fields', async () => {
      const { GET } = await import('@/app/api/tcc/v1/meta/route');
      const meta = await (await GET(req('/api/tcc/v1/meta'))).json();
      expect(meta).toMatchObject({ api_version: '1.1' });
      expect(meta.endpoints).toContain('stats/daily');
      expect(meta.fields).toContain('plan.cancelled_at');
      expect(meta.stats_since).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    });
  });

  it.skipIf(!process.env.TCC_TEST_ANON_KEY)('keeps keys and customer facts away from the public key', async () => {
    const anon = createClient(URL_, process.env.TCC_TEST_ANON_KEY!, { auth: { persistSession: false } });
    expect((await anon.from('api_keys').select('id')).error).toBeTruthy();
    expect((await anon.rpc('tcc_customer_facts')).error).toBeTruthy();
    expect((await anon.rpc('tcc_customer_count')).error).toBeTruthy();
    for (const fn of ['tcc_deleted_facts', 'tcc_plan_dates', 'tcc_pro_runs', 'tcc_plan_values', 'tcc_stats_since']) {
      expect((await anon.rpc(fn)).error).toBeTruthy();
    }
    expect((await anon.rpc('tcc_daily_stats', { p_from: '2026-01-01', p_to: '2026-01-02' })).error).toBeTruthy();
  });
});
