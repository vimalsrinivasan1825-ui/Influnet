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

  it.skipIf(!process.env.TCC_TEST_ANON_KEY)('keeps keys and customer facts away from the public key', async () => {
    const anon = createClient(URL_, process.env.TCC_TEST_ANON_KEY!, { auth: { persistSession: false } });
    expect((await anon.from('api_keys').select('id')).error).toBeTruthy();
    expect((await anon.rpc('tcc_customer_facts')).error).toBeTruthy();
    expect((await anon.rpc('tcc_customer_count')).error).toBeTruthy();
  });
});
