import { beforeEach, describe, expect, it, vi } from 'vitest';

const ME = '11111111-1111-4111-8111-111111111111';
const HER = '22222222-2222-4222-8222-222222222222';
const s = vi.hoisted(() => ({ role: 'business_owner', found: [] as string[], hidden: [] as string[], locked: [] as string[], saved: [] as unknown[] }));

vi.mock('@/lib/api', async () => {
  const { NextResponse } = await import('next/server');
  return {
    withAuth: async () => ({ ok: true, user: { id: ME }, role: s.role }),
    jsonError: (status: number, error: string) => NextResponse.json({ error }, { status }),
  };
});
vi.mock('@/lib/rate-limit', () => ({ enforceRateLimit: async () => null }));
vi.mock('@/lib/creator-lookup', () => ({ findCreatorIds: async () => s.found.map((userId) => ({ userId })) }));
vi.mock('@/lib/test-accounts', () => ({ hiddenFromViewer: async () => new Set(s.hidden) }));
vi.mock('@/lib/creator-setup', () => ({ lockedAmong: async () => new Set(s.locked) }));
vi.mock('@/lib/supabase/service', () => ({
  serviceRoleClient: () => ({
    from: (table: string) => {
      const q: any = {
        select: () => q, eq: () => q, order: () => q, limit: async () => ({ data: [] }),
        maybeSingle: async () => ({ data: table === 'brand_sources' ? (s.saved.at(-1) ?? null) : table === 'profiles' ? { name: 'Priya' } : { username: 'priya', avatar_url: null } }),
        upsert: async (row: unknown) => (s.saved.push(row), { error: null }),
      };
      return q;
    },
  }),
}));

const { GET, POST } = await import('@/app/api/brand-source/route');
const send = (body: unknown) => POST(new Request('http://x/api/brand-source', { method: 'POST', body: JSON.stringify(body) }));

beforeEach(() => Object.assign(s, { role: 'business_owner', found: [HER], hidden: [], locked: [], saved: [] }));

describe('/api/brand-source', () => {
  it('saves the creator and answers who it is', async () => {
    const body = await (await send({ source: 'creator', via: 'link', creator: 'priya' })).json();
    expect(s.saved).toEqual([expect.objectContaining({ user_id: ME, creator_id: HER, source: 'creator', via: 'link' })]);
    expect(body).toMatchObject({ source: 'creator', creator: { user_id: HER, username: 'priya', name: 'Priya' }, sent: false });
  });

  it('does not reveal or save a creator this business may not see', async () => {
    for (const who of ['hidden', 'locked'] as const) {
      Object.assign(s, { hidden: [], locked: [], [who]: [HER] });
      const body = await (await send({ source: 'creator', creator_id: HER })).json();
      expect(body).toEqual({ source: null, creator: null, sent: false, invite: null, not_ready: false });
    }
    expect(s.saved).toEqual([]);
  });

  it('says a typed name is right but not verified yet, and never of a test account', async () => {
    s.locked = [HER];
    expect(await (await send({ source: 'creator', creator: 'priya' })).json()).toMatchObject({ creator: null, not_ready: true });
    s.hidden = [HER];
    expect(await (await send({ source: 'creator', creator: 'priya' })).json()).toMatchObject({ creator: null, not_ready: false });
  });

  it('offers an invite when nobody is here by that name', async () => {
    s.found = [];
    expect(await (await send({ source: 'creator', creator: '@priya.travels' })).json()).toMatchObject({ creator: null, invite: { handle: 'priya.travels' } });
  });

  it('keeps another answer without a creator, and refuses creators', async () => {
    expect(await (await send({ source: 'ad' })).json()).toEqual({ source: 'ad', creator: null, sent: false, request: null });
    s.role = 'influencer';
    expect((await send({ source: 'ad' })).status).toBe(403);
    expect((await GET(new Request('http://x/api/brand-source'))).status).toBe(403);
  });
});
