import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextResponse } from 'next/server';

/** Who may read and change page designs, and what a refusal says. */

const h = vi.hoisted(() => ({
  role: 'influencer',
  tier: 'super',
  state: { enabled: true, instagram_verified: true, active: null, designs: [], stars: { earned: 0, used: 0, left: 0 } } as Record<string, unknown>,
  person: { dp: 'https://pics.example/a.jpg' } as { dp: string } | null,
  put: vi.fn(),
  get: vi.fn(),
  update: vi.fn(),
  audit: vi.fn(),
}));

vi.mock('@/lib/api', () => ({
  jsonError: (status: number, error: string) => NextResponse.json({ error }, { status }),
  adminJson: (_req: Request, body: unknown) => NextResponse.json(body),
  withAuth: async (_req: Request, opts?: { role?: string }) =>
    opts?.role && opts.role !== h.role
      ? { ok: false, res: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) }
      : { ok: true, role: h.role, user: { id: 'u1' }, supabase: { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { username: 'mira' } }) }) }) }) } },
  withAdmin: async () => ({
    ok: true,
    user: { id: 'a1', email: null },
    access: { tier: h.tier },
    supabase: { from: () => ({ update: (v: unknown) => { h.update(v); return { eq: () => ({ select: () => ({ maybeSingle: async () => ({ data: v, error: null }) }) }) }; } }) },
  }),
}));
vi.mock('@/lib/rate-limit', () => ({ enforceRateLimit: async () => null }));
vi.mock('@/lib/admin-audit', () => ({ auditAdmin: h.audit }));
vi.mock('@/lib/page-designs/mine', () => ({ myDesignPerson: async () => h.person }));
vi.mock('@/lib/page-designs/server', () => ({ designState: async () => h.state, putDesignOnPage: h.put, getDesign: h.get }));

import { GET } from '@/app/api/page-designs/route';
import { PUT } from '@/app/api/page-designs/active/route';
import { POST } from '@/app/api/page-designs/get/route';
import { PATCH } from '@/app/api/admin/level-up/designs/route';

const put = (body: unknown) => PUT(new Request('https://x.test/api/page-designs/active', { method: 'PUT', body: JSON.stringify(body) }));
const read = async (query = '?preview=1') => (await GET(new Request(`https://x.test/api/page-designs${query}`))).json();
const patch = (body: unknown) => PATCH(new Request('https://x.test/api/admin/level-up/designs', { method: 'PATCH', body: JSON.stringify(body) }));

beforeEach(() => {
  h.role = 'influencer';
  h.tier = 'super';
  h.state = { ...h.state, enabled: true };
  h.person = { dp: 'https://pics.example/a.jpg' };
  h.put.mockReset().mockImplementation(async (_u: string, design: string | null) => ({ ok: true, active: design }));
  h.update.mockReset();
  h.audit.mockReset();
});

describe('reading page designs', () => {
  it('gives a creator the state and their own preview data', async () => {
    expect(await read()).toMatchObject({ enabled: true, photo: true, person: { dp: 'https://pics.example/a.jpg' } });
  });
  it('builds the preview data only when asked for it', async () => {
    const light = await read('');
    expect(light).toMatchObject({ enabled: true });
    expect(light).not.toHaveProperty('person');
  });
  it('says only "not open" when the switch is off for them, or they are a brand', async () => {
    h.state = { ...h.state, enabled: false };
    expect(await read()).toEqual({ enabled: false });
    h.state = { ...h.state, enabled: true };
    h.role = 'business_owner';
    expect(await read()).toEqual({ enabled: false });
  });
});

describe('putting a design on the page', () => {
  it('passes the signed-in creator, never an id from the body', async () => {
    expect((await put({ design: 'studio' })).status).toBe(200);
    expect(h.put).toHaveBeenCalledWith('u1', 'studio');
    expect((await put({ design: 'studio', user_id: 'u2' })).status).toBe(400);
  });
  it('refuses brands and unknown designs', async () => {
    expect((await put({ design: 'nope' })).status).toBe(400);
    h.role = 'business_owner';
    expect((await put({ design: 'studio' })).status).toBe(403);
    expect(h.put).not.toHaveBeenCalled();
  });
  it('says why when the database refuses', async () => {
    h.put.mockResolvedValue({ ok: false, reason: 'verify_instagram' });
    const res = await put({ design: 'studio' });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'Verify your Instagram first', reason: 'verify_instagram' });
  });
  it.each([['finish_profile', /rest of your profile/], ['not_your_topic', /topic/]])('says why a design for a topic is refused: %s', async (reason, words) => {
    h.put.mockResolvedValue({ ok: false, reason });
    const res = await put({ design: 'fitness' });
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.reason).toBe(reason);
    expect(body.error).toMatch(words);
  });
  it('asks for a photo first, but always allows going back', async () => {
    h.person = { dp: '' };
    expect(await (await put({ design: 'studio' })).json()).toMatchObject({ reason: 'add_photo' });
    expect(h.put).not.toHaveBeenCalled();
    expect((await put({ design: null })).status).toBe(200);
  });
});

describe('the admin switch', () => {
  it('changes for a super admin and writes it down', async () => {
    expect((await patch({ mode: 'test' })).status).toBe(200);
    expect(h.update).toHaveBeenCalledWith({ mode: 'test', updated_by: 'a1' });
    expect(h.audit).toHaveBeenCalledWith(expect.objectContaining({ action: 'page_designs_switched', metadata: { mode: 'test' } }));
  });
  it('refuses everyone else and anything that is not a mode', async () => {
    h.tier = 'admin';
    expect((await patch({ mode: 'everyone' })).status).toBe(403);
    h.tier = 'super';
    expect((await patch({ mode: 'on' })).status).toBe(400);
    expect(h.update).not.toHaveBeenCalled();
  });
});

describe('getting a design with stars', () => {
  const get = (body: unknown) => POST(new Request('https://x.test/api/page-designs/get', { method: 'POST', body: JSON.stringify(body) }));
  it('is for creators and needs the price they were shown', async () => {
    h.role = 'business_owner';
    expect((await get({ design: 'bento', stars: 40 })).status).toBe(403);
    h.role = 'influencer';
    expect((await get({ design: 'bento' })).status).toBe(400);
    expect((await get({ design: 'nope', stars: 1 })).status).toBe(400);
    // It goes with a topic, so it is not for sale, at 0 stars either.
    expect((await get({ design: 'fitness', stars: 0 })).status).toBe(400);
  });
  it('pays for their own account only', async () => {
    h.get.mockResolvedValue({ ok: true, paid: 40, left: 60 });
    const res = await get({ design: 'bento', stars: 40 });
    expect(await res.json()).toEqual({ ok: true, paid: 40, left: 60 });
    expect(h.get).toHaveBeenLastCalledWith('u1', 'bento', 40);
  });
  it('takes no stars from somebody with no photo, whose page could not change', async () => {
    h.person = { dp: '' };
    h.get.mockClear();
    const res = await get({ design: 'bento', stars: 40 });
    expect(res.status).toBe(409);
    expect((await res.json()).reason).toBe('add_photo');
    expect(h.get).not.toHaveBeenCalled();
  });
  it('says how many are missing, and when the price moved', async () => {
    h.get.mockResolvedValue({ ok: false, reason: 'not_enough', left: 39, stars: 40 });
    const res = await get({ design: 'bento', stars: 40 });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ reason: 'not_enough', error: 'You need 1 more star' });
    h.get.mockResolvedValue({ ok: false, reason: 'price_changed', stars: 50 });
    expect((await (await get({ design: 'bento', stars: 40 })).json()).error).toMatch(/50 stars now/);
  });
});

describe('the price of a design', () => {
  it('is set by a super admin only, within limits', async () => {
    h.tier = 'admin';
    expect((await patch({ design: 'bento', stars: 10 })).status).toBe(403);
    h.tier = 'super';
    expect((await patch({ design: 'bento', stars: -1 })).status).toBe(400);
    expect((await patch({ design: 'bento', stars: 10, mode: 'off' })).status).toBe(400);
    expect(h.update).not.toHaveBeenCalled();
  });
});
