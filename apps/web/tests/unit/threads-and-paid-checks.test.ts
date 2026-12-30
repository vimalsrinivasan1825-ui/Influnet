import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SOCIAL_NETWORKS, openNetworks, ownershipGuide, socialNetwork, waitText, waiting } from '@influnet/core';

const rpc = vi.fn();
const undone = vi.fn();
vi.mock('@/lib/supabase/service', () => ({
  serviceRoleClient: () => ({ rpc, from: () => ({ delete: () => ({ eq: async (_: string, id: number) => (undone(id), { error: null }) }) }) }),
}));

const { parseThreadsPage } = await import('@/lib/social/threads');
const { takeCheck, waitResponse } = await import('@/lib/paid-checks');

const page = (...blocks: unknown[]) => `<html>${blocks.map((b) => `<script type="application/json" data-sjs>${JSON.stringify(b)}</script>`).join('')}</html>`;
const user = {
  username: 'asha.makes', full_name: 'Asha', biography: 'Food. influnet.io/asha', follower_count: 1234,
  bio_links: [{ url: 'https://influnet.io/asha' }], text_post_app_is_private: false, is_verified: false,
};

describe('a Threads page', () => {
  it('gives the bio, links and followers of the person asked for, not of someone on the page', () => {
    const html = page({ a: [{ user: { ...user, username: 'someone.else', follower_count: 9 } }] }, { b: { data: { user } } });
    expect(parseThreadsPage(html, 'asha.makes')).toMatchObject({
      links: ['https://influnet.io/asha'], biography: 'Food. influnet.io/asha', followerCount: 1234, isPrivate: false,
    });
  });
  it('says nothing when the profile is not on it, as on the login page', () => {
    expect(parseThreadsPage(page({ login: true }), 'asha.makes')).toBeNull();
    expect(parseThreadsPage('<script type="application/json">{"bio_links" broken</script>', 'asha.makes')).toBeNull();
  });
});

describe('the networks on offer', () => {
  it('puts Threads after X, and LinkedIn last as coming soon', () => {
    const keys = SOCIAL_NETWORKS.map((n) => n.key);
    expect(keys.indexOf('threads')).toBe(keys.indexOf('twitter') + 1);
    expect(SOCIAL_NETWORKS.filter((n) => n.soon).map((n) => n.key)).toEqual(['linkedin']);
    expect(socialNetwork('threads')?.counted && ownershipGuide('threads')?.steps.length).toBeTruthy();
  });
  it('leaves LinkedIn out of the count until someone already has it', () => {
    expect(openNetworks().map((n) => n.key)).not.toContain('linkedin');
    expect(openNetworks(['linkedin']).map((n) => n.key)).toContain('linkedin');
  });
});

describe('one paid check, then 24 hours', () => {
  beforeEach(() => { rpc.mockReset(); undone.mockReset(); });

  it('refuses the second with the time it opens again', async () => {
    const at = new Date(Date.now() + 5 * 3_600_000).toISOString();
    rpc.mockResolvedValue({ data: { ok: false, again_at: at }, error: null });
    const check = await takeCheck('u', 'count:instagram');
    expect(check).toEqual({ ok: false, againAt: at });
    const res = waitResponse('Instagram was updated less than 24 hours ago.', at);
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ error: 'Instagram was updated less than 24 hours ago. You can do it again in 5 hours.', again_at: at });
  });
  it('gives back a check the network never answered', async () => {
    rpc.mockResolvedValue({ data: { ok: true, id: 7, left: 0 }, error: null });
    const check = await takeCheck('u', 'count:instagram');
    if (check.ok) await check.undo();
    expect(undone).toHaveBeenCalledWith(7);
  });
  it('lets people through when the counter itself is broken', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'no table' } });
    expect((await takeCheck('u', 'count:instagram')).ok).toBe(true);
    rpc.mockRejectedValue(new Error('offline'));
    expect((await takeCheck('u', 'count:instagram')).ok).toBe(true);
  });
  it('says the wait in plain words', () => {
    const now = Date.parse('2026-12-30T10:00:00Z');
    const at = (ms: number) => new Date(now + ms).toISOString();
    expect([at(30_000), at(20 * 60_000), at(60 * 60_000), at(23.6 * 3_600_000)].map((x) => waitText(x, now))).toEqual(['in 1 minute', 'in 20 minutes', 'in 1 hour', 'in 24 hours']);
    expect([waiting(at(-1), now), waiting(null, now), waiting(at(60_000), now)]).toEqual([null, null, 'in 1 minute']);
  });
});
