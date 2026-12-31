import { beforeEach, describe, expect, it, vi } from 'vitest';

const rows: any[] = [];
const touched = vi.fn();
vi.mock('@/lib/service-client', () => ({
  serviceRoleClient: () => ({
    from: () => ({
      select: () => ({
        eq: (_col: string, hash: string) => ({
          maybeSingle: async () => ({ data: rows.find((r) => r.key_hash === hash) ?? null, error: null }),
        }),
      }),
      update: (patch: unknown) => ({
        eq: async () => {
          touched(patch);
          return { error: null };
        },
      }),
    }),
  }),
}));

import { hashKey, tccJson, withTccKey } from '@/lib/tcc/auth';
import { decodeCursor, encodeCursor, mergeByStamp, parseListParams, parseStatsParams } from '@/lib/tcc/query';
import { SUPPORTED_FIELDS, paymentDue, toCustomer, toDeletedStub, type CustomerFacts } from '@/lib/tcc/serialize';

const KEY = `influnet_live_${'a'.repeat(64)}`;

function seedKey(key: string, extra: Record<string, unknown> = {}) {
  rows.push({
    id: key,
    key_prefix: `${key.slice(0, 22)}`,
    key_hash: hashKey(key),
    scopes: ['tcc:read'],
    last_used_at: null,
    revoked_at: null,
    ...extra,
  });
}

const call = (authorization?: string) =>
  withTccKey(
    new Request('https://x.test/api/tcc/v1/meta', { headers: authorization ? { authorization } : {} }),
    async () => tccJson({ ok: true }),
  );

describe('withTccKey', () => {
  beforeEach(() => {
    rows.length = 0;
    touched.mockClear();
  });

  it('gives the same 401 for no key, a wrong key, a revoked key and a user token', async () => {
    const revoked = `influnet_live_${'b'.repeat(64)}`;
    seedKey(revoked, { revoked_at: '2026-01-01T00:00:00Z' });
    for (const auth of [undefined, `Bearer influnet_live_wrong`, `Bearer ${revoked}`, 'Bearer eyJhbGciOi.user.jwt']) {
      const res = await call(auth);
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({
        error: { code: 'invalid_api_key', message: 'API key is missing, wrong or revoked.' },
      });
    }
  });

  it('lets a valid key through and records its use', async () => {
    seedKey(KEY);
    const res = await call(`Bearer ${KEY}`);
    expect(res.status).toBe(200);
    expect(res.headers.get('access-control-allow-origin')).toBeNull();
    expect(touched).toHaveBeenCalledTimes(1);
  });

  it('refuses a key without the read scope', async () => {
    seedKey(KEY, { scopes: [] });
    expect((await call(`Bearer ${KEY}`)).status).toBe(403);
  });

  it('limits one key to 120 requests a minute with Retry-After', async () => {
    const busy = `influnet_live_${'c'.repeat(64)}`;
    seedKey(busy);
    let last = await call(`Bearer ${busy}`);
    for (let i = 0; i < 121; i += 1) last = await call(`Bearer ${busy}`);
    expect(last.status).toBe(429);
    expect(Number(last.headers.get('retry-after'))).toBeGreaterThan(0);
    expect((await last.json()).error.code).toBe('rate_limited');
  });
});

describe('list parameters', () => {
  const parse = (q: string) => parseListParams(new URLSearchParams(q));

  it('defaults to 200 from the beginning', () => {
    expect(parse('')).toEqual({ updatedSince: null, cursor: null, limit: 200, includeDeleted: false });
    expect(parse('include_deleted=true')).toMatchObject({ includeDeleted: true });
  });

  it.each(['updated_since=yesterday', 'updated_since=2026-01-01', 'limit=0', 'limit=501', 'limit=abc', 'cursor=zzz', 'include_deleted=maybe'])(
    'rejects %s',
    (q) => {
      expect(parse(q)).toHaveProperty('error');
    },
  );

  it('round-trips its cursor', () => {
    const c = { u: '2026-01-02T03:04:05.123+00:00', i: '11111111-2222-3333-4444-555555555555' };
    expect(decodeCursor(encodeCursor(c))).toEqual(c);
  });
});

const facts: CustomerFacts = {
  id: '11111111-2222-3333-4444-555555555555',
  role: 'influencer',
  updated_at: '2026-10-25T18:41:00+00:00',
  registered_at: '2026-09-14T06:12:00+00:00',
  phone: '+919876543210',
  alt_phone: null,
  email: 'a@example.com',
  profile_name: 'Asha',
  contact_name: null,
  company_name: null,
  username: 'asha',
  city: 'Chennai',
  state: 'Tamil Nadu',
  languages: ['Tamil', 'English'],
  last_active_at: null,
  app_version: '1.0.2',
  platform: 'android',
  profile_completed: true,
  social_linked: true,
  onboarding_completed: true,
  primary_count: 0,
  secondary_count: 0,
  last_action_at: null,
  is_pro: true,
  subscription: {
    tier: 'pro',
    status: 'active',
    current_period_end: '2026-11-01T20:00:00+00:00',
    grace_until: null,
    cancel_at_period_end: false,
  },
  price_paise: 99900,
  price_currency: 'INR',
  plan_monthly_paise: 99900,
  open_tickets: [{ id: 't1', subject: 'Help', status: 'open', created_at: '2026-10-22T09:15:00+00:00' }],
  payment_failed_at: null,
};

describe('customer record', () => {
  it('has exactly the fields of the contract', () => {
    expect(Object.keys(toCustomer(facts)).sort()).toEqual(
      [
        'id', 'app', 'name', 'phone', 'alt_phone', 'email', 'business_name', 'customer_type', 'city', 'state',
        'pincode', 'preferred_language', 'registered_at', 'last_active_at', 'app_version', 'platform',
        'acquisition_source', 'onboarding', 'usage', 'plan', 'payment_due', 'open_tickets', 'account_status',
        'updated_at', 'deleted_at',
      ].sort(),
    );
  });

  it('never carries a field the contract forbids', () => {
    const json = JSON.stringify(toCustomer(facts)).toLowerCase();
    for (const word of ['password', 'token', 'otp', 'aadhaar', 'pan_number', 'upi', 'razorpay', 'address']) {
      expect(json).not.toContain(word);
    }
  });

  it('says what a plan is worth a month: a year for Rs 999 is Rs 83.25, a gift is nothing', () => {
    expect(toCustomer({ ...facts, plan_monthly_paise: 8325 }).plan.monthly_value).toEqual({ amount: 83.25, currency: 'INR' });
    expect(toCustomer({ ...facts, plan_monthly_paise: 0 }).plan.monthly_value).toBeNull();
    // What is due next is the normal price either way.
    expect(toCustomer({ ...facts, plan_monthly_paise: 8325 }).payment_due?.amount).toEqual({ amount: 999, currency: 'INR' });
  });

  it('converts paise to rupees and reports the furthest onboarding step', () => {
    const c = toCustomer(facts);
    expect(c.plan.monthly_value).toEqual({ amount: 999, currency: 'INR' });
    expect(c.onboarding.stage).toBe('social_linked');
    expect(toCustomer({ ...facts, primary_count: 2 }).onboarding.stage).toBe('first_campaign');
    expect(toCustomer({ ...facts, secondary_count: 1 }).onboarding.stage).toBe('first_collaboration');
  });

  it('sends null for a state or language TCC does not know', () => {
    const c = toCustomer({ ...facts, state: 'TN', languages: ['Marathi'] });
    expect(c.state).toBeNull();
    expect(c.preferred_language).toBeNull();
  });

  it('uses the business contact name and company', () => {
    const c = toCustomer({ ...facts, role: 'business_owner', contact_name: 'Ravi', company_name: 'Ravi Foods', is_pro: false });
    expect(c).toMatchObject({ name: 'Ravi', business_name: 'Ravi Foods', customer_type: 'Business owner', payment_due: null });
    expect(c.plan).toMatchObject({ name: 'Free', is_paid: false, monthly_value: null });
  });
});

describe('payment due', () => {
  const now = Date.parse('2026-10-20T00:00:00Z');
  const sub = facts.subscription!;
  const due = (patch: Partial<typeof sub>, at = now) => paymentDue({ ...facts, subscription: { ...sub, ...patch } }, at);

  it('is upcoming on the India calendar date of the renewal', () => {
    // 20:00 UTC is already the next day in India.
    expect(due({})).toEqual({ amount: { amount: 999, currency: 'INR' }, due_date: '2026-11-02', status: 'upcoming' });
  });

  it('is overdue, then expired, when the charge keeps failing', () => {
    expect(due({ status: 'pending' })?.status).toBe('overdue');
    expect(due({ status: 'halted', grace_until: '2026-10-25T00:00:00Z' })?.status).toBe('overdue');
    expect(due({ status: 'halted', grace_until: '2026-10-01T00:00:00Z' })?.status).toBe('expired');
  });

  it('is nothing when the creator cancelled', () => {
    expect(due({ cancel_at_period_end: true })).toBeNull();
    expect(due({ status: 'cancelled' })).toBeNull();
  });
});

describe('1.1: plan dates', () => {
  it('sends when the current Pro run started, and no cancelled date while Pro', () => {
    const c = toCustomer({ ...facts, plan_started_at: '2026-10-02T05:00:00+00:00' });
    expect(c.plan).toMatchObject({ is_paid: true, started_at: '2026-10-02T05:00:00.000Z', cancelled_at: null });
  });

  it('sends when Pro ran out for someone now on Free', () => {
    const c = toCustomer({ ...facts, is_pro: false, plan_cancelled_at: '2026-11-01T05:00:00+00:00' });
    expect(c.plan).toMatchObject({ name: 'Free', is_paid: false, started_at: null, cancelled_at: '2026-11-01T05:00:00.000Z' });
  });

  it('picks the first language TCC can route by', () => {
    expect(toCustomer({ ...facts, languages: ['Marathi', 'Hindi'] }).preferred_language).toBe('Hindi');
  });
});

describe('1.1: deleted accounts', () => {
  const stub = toDeletedStub({
    id: '99999999-2222-3333-4444-555555555555',
    role: 'influencer',
    updated_at: '2026-12-10T09:14:00+00:00',
    deleted_at: '2026-12-10T09:14:00+00:00',
    registered_at: '2026-03-02T11:00:00+00:00',
    last_active_at: null,
    city: 'Madurai',
  });

  it('is a stub with dates only and the same keys as a live record', () => {
    expect(stub).toMatchObject({ account_status: 'deleted', name: null, phone: null, email: null, deleted_at: '2026-12-10T09:14:00.000Z' });
    expect(Object.keys(stub).sort()).toEqual(Object.keys(toCustomer(facts)).sort());
  });

  it('shares one order with live customers', () => {
    const a = [{ id: 'b', updated_at: '2026-12-01T00:00:00Z' }, { id: 'a', updated_at: '2026-12-03T00:00:00Z' }];
    const b = [{ id: 'c', updated_at: '2026-12-02T00:00:00Z' }, { id: 'a0', updated_at: '2026-12-03T00:00:00Z' }];
    expect(mergeByStamp(a, b).map((r) => r.id)).toEqual(['b', 'c', 'a', 'a0']);
  });
});

describe('1.1: stats/daily parameters', () => {
  const now = new Date('2026-12-17T03:00:00Z');
  const parse = (q: string) => parseStatsParams(new URLSearchParams(q), now);

  it('defaults to to = today in India', () => {
    expect(parse('from=2026-12-01')).toEqual({ from: '2026-12-01', to: '2026-12-17' });
  });

  it.each(['', 'from=2026-13-01', 'from=2026-02-30', 'from=17-12-2026', 'from=2026-12-10&to=2026-12-01', 'from=2025-01-01&to=2026-12-01'])(
    'refuses %s',
    (q) => expect(parse(q)).toHaveProperty('error'),
  );

  it('allows exactly 400 days', () => {
    expect(parse('from=2025-11-13&to=2026-12-17')).toEqual({ from: '2025-11-13', to: '2026-12-17' });
  });
});

describe('1.1: meta field list', () => {
  it('lists only fields the record has, and not pincode or acquisition source', () => {
    const c = toCustomer(facts) as Record<string, unknown>;
    for (const f of SUPPORTED_FIELDS) expect(f.split('.')[0] in c).toBe(true);
    expect(SUPPORTED_FIELDS).not.toContain('pincode');
    expect(SUPPORTED_FIELDS).not.toContain('acquisition_source');
  });
});
