import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { NextResponse } from 'next/server';
import { linkMissingWords, verifyDeadline } from '@influnet/core';

/** The Influnet link has to stay on Instagram (migration 258): asking for it back, and letting it back in. */

const h = vi.hoisted(() => ({
  link: null as null | { state: string; handle: string; days_left: number | null },
  news: null as string | null,
  one: { ok: true, user_id: 'c1' } as Record<string, unknown>,
  look: null as null | Record<string, unknown>,
  claim: { status: 'verified', verified_at: 'x' } as Record<string, unknown> | null,
  profile: null as null | Record<string, unknown>,
  setup: null as null | Record<string, unknown>,
  calls: [] as [string, Record<string, unknown>][],
  notify: vi.fn(),
  email: vi.fn(),
  fetchProfile: vi.fn(),
  nextCard: vi.fn(),
  isSuper: true,
}));

const rpc = vi.hoisted(() => async (fn: string, args: Record<string, unknown>) => {
  h.calls.push([fn, args]);
  const data = {
    instagram_link_for_app: h.link, instagram_link_take_news: h.news, instagram_link_one: h.one,
    instagram_link_expect: { handle: 'asha', instagram_id: null, username: 'asha_in', previous: [] },
    instagram_link_look: h.look,
  }[fn] ?? null;
  return { data, error: null };
});
const chain = vi.hoisted(() => () => {
  const q: Record<string, unknown> = {};
  for (const k of ['select', 'eq', 'limit', 'order']) q[k] = () => q;
  q.maybeSingle = async () => ({ data: h.claim, error: null });
  return q;
});

vi.mock('@/lib/api', () => ({
  jsonError: (status: number, error: string) => NextResponse.json({ error }, { status }),
  adminJson: (_r: Request, body: unknown) => NextResponse.json(body),
  withAuth: async () => ({ ok: true, role: 'influencer', user: { id: 'c1' }, supabase: { from: chain, rpc } }),
  withAdmin: async () => ({ ok: true, user: { id: 'a1', email: null }, supabase: { rpc } }),
  withSuperAdmin: async () => (h.isSuper ? { ok: true, user: { id: 'a1', email: null }, supabase: { rpc } } : { ok: false, res: NextResponse.json({}, { status: 403 }) }),
}));
vi.mock('@/lib/service-client', () => ({ serviceRoleClient: () => ({ rpc, from: chain }), privileged: (x: unknown) => x }));
vi.mock('@/lib/rate-limit', () => ({ enforceRateLimit: async () => null }));
vi.mock('@/lib/notify', () => ({ notifyUser: h.notify }));
vi.mock('@/lib/admin-audit', () => ({ auditAdmin: async () => {} }));
vi.mock('@/lib/analytics-server', () => ({ captureServer: () => {} }));
vi.mock('@/lib/email/policy', () => ({ deliverEmail: h.email }));
vi.mock('@/lib/social-snapshot', () => ({ captureInstagramSnapshot: async () => {}, captureSocialSnapshot: async () => {} }));
vi.mock('@/lib/instagram', async (real) => ({ ...(await real<object>()), fetchInstagramProfile: h.fetchProfile, activeProvider: () => 'apify' }));
vi.mock('@/lib/creator-setup', () => ({ nextAppCard: h.nextCard, creatorSetup: async () => h.setup, markAppCard: async () => {}, tellLostInstagram: async () => {} }));
vi.mock('@/lib/verification-ownership', async (real) => ({ ...(await real<object>()), ownUsername: async () => 'asha_in', rescoreAfterOwnership: async () => null }));

import { GET as status, POST as ownership } from '@/app/api/verification/ownership/route';
import { GET as creators, POST as one } from '@/app/api/admin/verifications/link-checks/route';
import { GET as cards } from '@/app/api/app-cards/route';
import { recordLinkAnswer } from '@/lib/instagram-link';

const LINK = 'https://influnet.io/asha_in';
const seen = (links: string[], more = {}) => ({ pk: '9', username: 'asha', externalUrls: links, linksKnown: true, followerCount: 10, isPrivate: false, ...more });
const post = (route: (r: Request) => Promise<Response>, body: unknown) => route(new Request('https://influnet.io/x', { method: 'POST', body: JSON.stringify(body) }));
const confirm = () => post(ownership, { action: 'confirm', handle: 'asha' });
const recorded = () => h.calls.filter(([fn]) => fn === 'instagram_link_record');
const gone = { state: 'removed', handle: 'asha', days_left: 5 };

beforeEach(() => {
  Object.assign(h, { link: null, news: null, one: { ok: true, user_id: 'c1' }, look: { handle: 'asha', instagram_id: null, username: 'asha_in', previous: [] }, claim: { status: 'verified' }, setup: null, calls: [], isSuper: true });
  h.notify.mockReset();
  h.email.mockReset();
  h.fetchProfile.mockReset();
  h.nextCard.mockReset().mockResolvedValue({ id: 'card' });
});

describe('verifying again', () => {
  it('spends no lookup on somebody whose link is there', async () => {
    expect(await (await confirm()).json()).toMatchObject({ verified: true });
    expect(h.fetchProfile).not.toHaveBeenCalled();
  });

  it('says yes only once the link is really back, and writes that down', async () => {
    h.link = { ...gone, state: 'paused' };
    h.fetchProfile.mockResolvedValue(seen([LINK]));
    expect(await (await confirm()).json()).toMatchObject({ verified: true, link_back: true });
    expect(recorded()).toHaveLength(1);
    expect(recorded()[0][1]).toMatchObject({ p_result: 'present', p_caller: 'verify' });
  });

  it('a try that does not find it is never counted against them', async () => {
    h.link = gone;
    h.fetchProfile.mockResolvedValue(seen([]));
    const body = await (await confirm()).json();
    expect(body.verified).toBe(false);
    expect(body.message).toMatch(/couldn't find your Influnet link/);
    expect(recorded()).toEqual([]);
  });

  it('is not a no when Instagram cannot be read', async () => {
    h.link = gone;
    h.fetchProfile.mockRejectedValue(new Error('down'));
    expect((await confirm()).status).toBe(503);
    expect(recorded()).toEqual([]);
  });

  it('a paused creator is not reported as verified; one only asked still is', async () => {
    const ask = async () => (await status(new Request('https://influnet.io/x?handle=asha'))).json();
    h.link = { ...gone, state: 'paused' };
    expect(await ask()).toMatchObject({ status: 'none', link: { state: 'paused' } });
    h.link = gone;
    expect(await ask()).toMatchObject({ status: 'verified', link: { state: 'removed' } });
  });
});

describe('telling the creator', () => {
  const answer = { result: 'missing', reason: 'links_checked', instagramId: null } as const;
  const context = { source: 'free', caller: 'snapshot', provider: 'apify' } as const;
  it('sends one notification when there is news, never an email, and none otherwise', async () => {
    const db = { rpc } as never;
    await recordLinkAnswer(db, 'c1', answer, context);
    expect(h.notify).not.toHaveBeenCalled();
    h.news = 'removed';
    await recordLinkAnswer(db, 'c1', answer, context);
    expect(h.notify).toHaveBeenCalledTimes(1);
    expect(h.notify.mock.calls[0][0]).toMatchObject({ userId: 'c1', type: 'verification', link: '/dashboard/verification' });
    expect(h.notify.mock.calls[0][0]).not.toHaveProperty('email');
  });
  it('emails them only when no phone of theirs could be reached', async () => {
    h.news = 'removed';
    const phones = (sent: unknown) => h.notify.mockImplementation(async (n: { onPush?: (s: unknown) => void }) => { n.onPush?.(sent); return true; });
    phones([{ token: 't', ticket: { status: 'ok' } }]);
    await recordLinkAnswer({ rpc } as never, 'c1', answer, context);
    expect(h.email).not.toHaveBeenCalled();
    for (const sent of [[], null, [{ token: 't', ticket: { status: 'error' } }]]) {
      h.email.mockClear();
      phones(sent);
      await recordLinkAnswer({ rpc } as never, 'c1', answer, context);
      expect(h.email).toHaveBeenCalledTimes(1);
      expect(h.email.mock.calls[0][0]).toMatchObject({ userId: 'c1', categoryOverride: 'account', data: { link: '/dashboard/verification' } });
    }
  });
  it('a notification that fails does not lose the answer', async () => {
    h.news = 'paused';
    h.notify.mockRejectedValue(new Error('x'));
    await expect(recordLinkAnswer({ rpc } as never, 'c1', answer, context)).resolves.toBeUndefined();
  });
});

describe('the console', () => {
  it('is for a super admin, and passes a refusal on', async () => {
    h.isSuper = false;
    expect((await post(one, { username: 'asha_in', action: 'pause' })).status).toBe(403);
    h.isSuper = true;
    h.one = { ok: false, reason: 'test_only' };
    expect((await post(one, { username: 'asha_in', action: 'pause' })).status).toBe(403);
    expect((await post(one, { username: 'asha_in', action: 'find' })).status).toBe(400);
  });
  it('changes nothing when Instagram cannot be read', async () => {
    h.fetchProfile.mockResolvedValue(null);
    expect((await post(one, { username: 'asha_in', action: 'check' })).status).toBe(503);
    expect(recorded()).toEqual([]);
  });
  it('checks one creator, saves the answer and shows the links that are there', async () => {
    h.fetchProfile.mockResolvedValue(seen(['https://shop.example']));
    const res = await post(one, { username: 'asha_in', action: 'check' });
    expect(await res.json()).toEqual({ ok: true, link: null, found: { result: 'missing', reason: 'links_checked', links: ['https://shop.example'] } });
    expect(recorded()).toHaveLength(1);
    expect(recorded()[0][1]).toMatchObject({ p_user: 'c1', p_caller: 'admin', p_result: 'missing' });
    // The switch is not asked: this is one creator, by hand.
    expect(h.calls.some(([fn]) => fn === 'instagram_link_expect')).toBe(false);
  });
  it('says so, and pays for nothing, when they never verified an Instagram', async () => {
    h.look = null;
    const res = await post(one, { username: 'asha_in', action: 'check' });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe('They have no verified Instagram.');
    expect(h.fetchProfile).not.toHaveBeenCalled();
  });
  it('shows no links of an account that is not theirs', async () => {
    h.look = { ...h.look, instagram_id: '1' };
    h.fetchProfile.mockResolvedValue(seen(['https://other.example']));
    expect((await (await post(one, { username: 'asha_in', action: 'check' })).json()).found).toEqual({ result: 'unknown', reason: 'wrong_account', links: [] });
  });
  it('looks creators up by what was typed', async () => {
    await creators(new Request('https://influnet.io/x?q=%20asha%20&gone=1'));
    expect(h.calls).toEqual([['instagram_link_people', { p_q: 'asha', p_gone: true }]]);
  });
});

describe('the card at opening', () => {
  const open = async (q: string) => (await cards(new Request(`https://influnet.io/api/app-cards${q}`))).json();
  it('gives way to the missing link', async () => {
    expect((await open('?seen=')).card).toEqual({ id: 'card' });
    h.setup = { link: gone };
    expect((await open('?seen=')).card).toBeNull();
  });
  it('passes on what this phone has opened, and tells an old app from an empty list', async () => {
    await open('?seen=links,designs,BAD!');
    await open('?seen=');
    await open('');
    expect(h.nextCard.mock.calls.map((c) => c[1])).toEqual([['new_links', 'new_designs'], [], null]);
  });
});

describe('the words', () => {
  it('names a day only when something ends, and never blames', () => {
    const say = (state: 'removed' | 'paused', days_left: number | null) => linkMissingWords({ state, handle: 'asha', days_left });
    expect(say('removed', null).deadline).toBeNull();
    expect(say('removed', 1).deadline).toBe('1 day left to keep your verification');
    expect(say('removed', 0).deadline).toMatch(/last day/);
    expect(say('paused', null).body).toMatch(/come straight back/);
    expect(verifyDeadline({ locked: true, days_left: 3, link: { state: 'paused', handle: 'asha', days_left: null } })).toBeNull();
  });
});

describe('migration 258', () => {
  const sql = readFileSync(join(__dirname, '../../../../supabase/migrations/258_instagram_link_must_stay.sql'), 'utf8');
  it('turns nothing on by itself', () => {
    expect(sql).not.toMatch(/UPDATE public\.instagram_link_settings SET mode/);
    expect(sql).not.toMatch(/ALTER COLUMN mode SET DEFAULT/);
  });
  it('never cancels the proof itself to pause somebody', () => {
    const pause = sql.slice(sql.indexOf('FUNCTION public.instagram_link_pause('), sql.indexOf('FUNCTION public.instagram_link_restore('));
    expect(pause).not.toContain('social_account_claims');
  });
});
