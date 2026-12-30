import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTtlCache } from '@/lib/ttl-cache';
import { dailySeries } from '@/lib/home-rollup';

const rpc = vi.fn();
const getUser = vi.fn();
const getClaims = vi.fn();
const single = vi.fn();
vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    rpc,
    auth: { getUser, getClaims },
    from: () => ({ select: () => ({ eq: () => ({ single }) }) }),
  }),
}));
vi.mock('@/lib/account-sessions', () => ({
  claimSession: vi.fn(async () => null),
  noteBuild: vi.fn(async () => {}),
  endedReason: vi.fn(async () => null),
  endedBody: () => ({ error: 'Unauthorized' }),
}));

describe('createTtlCache', () => {
  it('asks once for a burst of callers', async () => {
    const c = createTtlCache<number>({ ttlMs: 1000, max: 10 });
    const load = vi.fn(async () => 7);
    expect(await Promise.all([c.get('a', load), c.get('a', load), c.get('a', load)])).toEqual([7, 7, 7]);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('does not remember a failure', async () => {
    const c = createTtlCache<number>({ ttlMs: 1000, max: 10 });
    await expect(c.get('a', async () => { throw new Error('down'); })).rejects.toThrow('down');
    expect(await c.get('a', async () => 1)).toBe(1);
  });

  it('expires, and never grows past max', async () => {
    vi.useFakeTimers();
    try {
      const c = createTtlCache<number>({ ttlMs: 1000, max: 2 });
      for (const k of ['a', 'b', 'c']) await c.get(k, async () => 1);
      const again = vi.fn(async () => 2);
      expect(await c.get('a', again)).toBe(2); // evicted
      expect(await c.get('c', again)).toBe(1); // still held
      vi.advanceTimersByTime(1001);
      expect(await c.get('c', again)).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('dailySeries', () => {
  it('buckets by the Indian calendar day, today last', () => {
    // 20:00 UTC on the 22nd is already 01:30 on the 23rd in India.
    const now = Date.parse('2026-12-22T20:00:00Z');
    expect(dailySeries(['2026-12-22T19:00:00Z', '2026-12-22T10:00:00Z', '2020-01-01T00:00:00Z', null], 3, now))
      .toEqual([0, 1, 1]);
  });
});

describe('withAuth identity reuse', () => {
  const token = (claims: object) =>
    `Bearer x.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.y`;
  const req = (method: string, auth: string) =>
    new Request('http://t/api/x', { method, headers: { Authorization: auth } });
  const claimsFor = (sub: string) => ({ data: { claims: { sub, role: 'authenticated', email: 'u1@t.com' } }, error: null });
  const live = Math.floor(Date.now() / 1000) + 3600;

  beforeEach(async () => {
    rpc.mockResolvedValue({ data: null, error: null });
    getUser.mockReset().mockResolvedValue({ data: { user: { id: 'u1' } }, error: null });
    getClaims.mockReset().mockResolvedValue(claimsFor('u1'));
    single.mockReset().mockResolvedValue({ data: { role: 'influencer' }, error: null });
    (await import('@/lib/api')).__resetIdentityCache();
  });

  it('verifies once for repeated reads, but again for every write', async () => {
    const { withAuth } = await import('@/lib/api');
    const t = token({ sub: 'u1', exp: live });
    await withAuth(req('GET', t));
    const second = await withAuth(req('GET', t));
    expect(second.ok && second.role).toBe('influencer');
    expect(getClaims).toHaveBeenCalledTimes(1);
    await withAuth(req('POST', t));
    await withAuth(req('POST', t));
    expect(getClaims).toHaveBeenCalledTimes(3);
    expect(getUser).not.toHaveBeenCalled();
  });

  it('checks the token itself, and asks the auth server only when told to', async () => {
    const { withAuth } = await import('@/lib/api');
    const t = token({ sub: 'u1', exp: live });
    const r = await withAuth(req('POST', t));
    expect(r.ok && r.user).toMatchObject({ id: 'u1', email: 'u1@t.com' });
    expect(getClaims).toHaveBeenCalledWith(t.replace('Bearer ', ''));
    await withAuth(req('POST', t), { fresh: true });
    await withAuth(req('GET', t), { fresh: true });
    expect(getUser).toHaveBeenCalledTimes(2);
  });

  it('refuses a token that is not a signed-in person', async () => {
    const { withAuth } = await import('@/lib/api');
    getClaims.mockResolvedValue({ data: { claims: { sub: 'u1', role: 'service_role' } }, error: null });
    const r = await withAuth(req('GET', token({ sub: 'u1', exp: live })));
    expect(!r.ok && r.res.status).toBe(401);
  });

  it('says "try again", not "signed out", when the signing key cannot be fetched', async () => {
    const { withAuth } = await import('@/lib/api');
    getClaims.mockResolvedValue({ data: null, error: Object.assign(new Error('down'), { name: 'AuthRetryableFetchError' }) });
    const r = await withAuth(req('GET', token({ sub: 'u1', exp: live })));
    expect(!r.ok && r.res.status).toBe(503);
  });

  it('never reuses the answer for an admin check or an expiring token', async () => {
    const { withAuth } = await import('@/lib/api');
    const t = token({ sub: 'u1', exp: live });
    await withAuth(req('GET', t), { role: 'admin' });
    await withAuth(req('GET', t), { role: 'admin' });
    expect(getUser).toHaveBeenCalledTimes(2);
    const dying = token({ sub: 'u1', exp: Math.floor(Date.now() / 1000) + 5 });
    await withAuth(req('GET', dying));
    await withAuth(req('GET', dying));
    expect(getClaims).toHaveBeenCalledTimes(2);
  });

  it('answers every waiting caller when the token is refused, and remembers nothing', async () => {
    const { withAuth } = await import('@/lib/api');
    getClaims.mockResolvedValue({ data: null, error: new Error('bad jwt') });
    const t = token({ sub: 'u1', exp: live });
    const all = await Promise.all([withAuth(req('GET', t)), withAuth(req('GET', t))]);
    for (const r of all) {
      expect(r.ok).toBe(false);
      if (!r.ok) expect(await r.res.json()).toEqual({ error: 'Unauthorized' });
    }
    getClaims.mockResolvedValue(claimsFor('u1'));
    expect((await withAuth(req('GET', t))).ok).toBe(true);
  });

  it('reads the role of the CONFIRMED user when the token claims another id', async () => {
    const { withAuth } = await import('@/lib/api');
    single
      .mockResolvedValueOnce({ data: { role: 'admin' }, error: null }) // for the claimed id
      .mockResolvedValueOnce({ data: { role: 'influencer' }, error: null });
    const r = await withAuth(req('GET', token({ sub: 'someone-else', exp: live })));
    expect(r.ok && r.role).toBe('influencer');
  });
});

describe('rate-limit statistics', () => {
  beforeEach(() => {
    process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'k';
    process.env.NEXT_PUBLIC_SUPABASE_URL ??= 'http://t';
    rpc.mockReset().mockResolvedValue({ error: null });
  });
  afterEach(() => vi.useRealTimers());

  it('writes many hits as one row in one call', async () => {
    const { recordRateLimitHit, flushRateLimitHits } = await import('@/lib/rate-limit-log');
    for (let i = 0; i < 5; i++) recordRateLimitHit({ bucket: 'b', identity: 'u', ok: i < 3, limit: 3 });
    expect(rpc).not.toHaveBeenCalled();
    await flushRateLimitHits();
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc.mock.calls[0]![1].p_rows).toMatchObject([{ bucket: 'b', identity: 'u', requests: 5, limited: 2 }]);
    await flushRateLimitHits();
    expect(rpc).toHaveBeenCalledTimes(1);
  });
});
