import { beforeEach, describe, expect, it, vi } from 'vitest';

/** Rows per table, for the caller's own client and for the service role. */
let own: Record<string, unknown> = {};
let service: Record<string, unknown> = {};
let role = 'influencer';
/** What get_business_eligibility answers: null when the brand's page is closed to this person. */
let brandPage: unknown = null;
const updates: unknown[] = [];
const client = (rows: () => Record<string, unknown>) => ({
  rpc: async () => ({ data: brandPage, error: null }),
  from: (table: string) => {
    const q: Record<string, unknown> = {};
    const result = () => {
      const v = rows()[table];
      return v instanceof Error ? { data: null, error: v } : { data: v ?? null, error: null, count: Array.isArray(v) ? v.length : 0 };
    };
    const one = () => { const r = result(); return { ...r, data: Array.isArray(r.data) ? r.data[0] ?? null : r.data }; };
    for (const m of ['select', 'eq', 'in', 'or', 'order', 'range', 'gt', 'insert']) q[m] = () => q;
    q.update = (v: unknown) => { updates.push(v); return q; };
    q.single = async () => one();
    q.maybeSingle = async () => one();
    q.then = (ok: (v: unknown) => unknown) => Promise.resolve(result()).then(ok);
    return q;
  },
});
vi.mock('@/lib/supabase/service', () => ({ serviceRoleClient: () => client(() => service) }));
vi.mock('@/lib/test-accounts', () => ({ hiddenFromViewer: async () => new Set() }));
vi.mock('@/lib/business-cards', () => ({ businessCards: async () => new Map(), campaignBrand: async () => ({ name: 'Kavi', username: 'kavi' }) }));
vi.mock('@/lib/level-up', () => ({ creatorsLevelUp: async () => new Map() }));
vi.mock('@/lib/rate-limit', () => ({ enforceRateLimit: async () => null }));
vi.mock('@/lib/entitlements', () => ({ requireWeeklyQuota: async () => null, releaseWeeklyQuota: async () => {}, requireLiveCampaignQuota: async () => null }));
const notifyUser = vi.fn(async (_n: { userId: string; title: string; link?: string | null }) => {});
vi.mock('@/lib/notify', () => ({ notifyUser: (n: never) => notifyUser(n) }));
vi.mock('@/lib/api', async (orig) => ({
  ...(await orig<typeof import('@/lib/api')>()),
  withAuth: async () => ({ ok: true, supabase: client(() => own), user: { id: 'me' }, role }),
}));

const { GET: list } = await import('@/app/api/campaigns/route');
const { GET: getOne } = await import('@/app/api/campaigns/[id]/route');
const { POST: apply } = await import('@/app/api/campaigns/[id]/applications/route');
const { PATCH: answer } = await import('@/app/api/campaigns/[id]/applications/[appId]/route');

const closed = { id: 'c1', title: 'Reels', status: 'closed', business_user_id: 'brand' };
const ctx = { params: Promise.resolve({ id: 'c1', appId: 'a1' }) };
const req = (body?: unknown) => new Request('http://t/x', body ? { method: 'POST', body: JSON.stringify(body) } : undefined);
const app = (status: string, creator = 'maker', brand = 'me') => ({ id: 'a1', status, creator_user_id: creator, campaign: { business_user_id: brand, title: 'Reels' } });

beforeEach(() => { own = {}; service = {}; role = 'influencer'; brandPage = null; updates.length = 0; notifyUser.mockClear(); });

describe('a closed campaign', () => {
  it('stays open to a creator who applied', async () => {
    own = { campaign_applications: [{ id: 'a1' }] };
    service = { campaigns: [closed], user_blocks: [] };
    expect((await getOne(req(), ctx)).status).toBe(200);
  });
  it('links to the brand only when its page would open', async () => {
    own = { campaign_applications: [{ id: 'a1' }] };
    service = { campaigns: [closed], user_blocks: [] };
    const link = async () => (await (await getOne(req(), ctx)).json()).campaign.brand;
    expect(await link()).toEqual({ name: 'Kavi', username: null });
    brandPage = { userId: 'brand' };
    expect(await link()).toEqual({ name: 'Kavi', username: 'kavi' });
  });
  it('is not found for anyone else', async () => {
    service = { campaigns: [closed], user_blocks: [] };
    expect((await getOne(req(), ctx)).status).toBe(404);
  });
  it('is not found when either side blocked the other, or blocks cannot be read', async () => {
    own = { campaign_applications: [{ id: 'a1' }] };
    service = { campaigns: [closed], user_blocks: [{ blocker_id: 'brand', blocked_id: 'me' }] };
    expect((await getOne(req(), ctx)).status).toBe(404);
    service = { campaigns: [closed], user_blocks: new Error('down') };
    expect((await getOne(req(), ctx)).status).toBe(404);
  });
});

describe('the applied list', () => {
  const ask = () => list(new Request('http://t/api/campaigns?applied=true'));
  const mine = { id: 'a1', campaign_id: 'c1', status: 'accepted', proposed_rate: null, created_at: '2026-12-01' };
  it('keeps a closed campaign', async () => {
    own = { campaign_applications: [mine] };
    service = { campaigns: [closed], user_blocks: [] };
    expect((await (await ask()).json()).campaigns).toMatchObject([{ id: 'c1', my_application: { status: 'accepted' } }]);
  });
  it('says so when it could not be read, instead of showing nothing', async () => {
    own = { campaign_applications: [mine] };
    for (const broken of [{ campaigns: new Error('down'), user_blocks: [] }, { campaigns: [closed], user_blocks: new Error('down') }]) {
      service = broken;
      expect((await ask()).status).toBe(500);
    }
  });
});

describe('who is told', () => {
  it('tells the brand when a creator applies', async () => {
    let looked = 0;
    own = {
      campaigns: [{ ...closed, status: 'live', expires_at: null }], profiles: [{ name: 'Asha' }],
      // Not applied yet on the first look; then the new row.
      get campaign_applications() { return looked++ ? [{ id: 'a1' }] : null; },
    };
    expect((await apply(req({ pitch: 'I wear sarees every week' }), ctx)).status).toBe(201);
    expect(notifyUser).toHaveBeenCalledWith(expect.objectContaining({ userId: 'brand', title: 'Asha applied', link: '/dashboard/campaigns/c1' }));
  });
  it('tells the creator about the shortlist and a no', async () => {
    own = { campaign_applications: [app('applied')], profiles: [{ name: 'Kavi' }] };
    await answer(req({ action: 'shortlist' }), ctx);
    await answer(req({ action: 'decline' }), ctx);
    expect(notifyUser.mock.calls.map(([n]) => [n.userId, n.title])).toEqual([['maker', 'You are on the shortlist'], ['maker', 'Not this time']]);
  });
});

describe('answers that make no sense', () => {
  it('cannot move a creator who left or was accepted', async () => {
    for (const s of ['withdrawn', 'accepted']) {
      own = { campaign_applications: [app(s)] };
      expect((await answer(req({ action: 'decline' }), ctx)).status).toBe(409);
    }
    expect(updates).toEqual([]);
  });
  it('lets a shortlisted creator step back, but not an accepted one', async () => {
    own = { campaign_applications: [app('shortlisted', 'me', 'brand')] };
    expect((await answer(req({ action: 'withdraw' }), ctx)).status).toBe(200);
    own = { campaign_applications: [app('accepted', 'me', 'brand')] };
    expect((await answer(req({ action: 'withdraw' }), ctx)).status).toBe(400);
    expect(notifyUser).not.toHaveBeenCalled();
  });
});
