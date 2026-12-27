import { beforeEach, describe, expect, it, vi } from 'vitest';
import { linkViews, type LinkVisitSummary } from '@influnet/core';

const viewRpc = vi.fn(async () => ({ error: null }));
const record = vi.fn(async (...args: unknown[]) => args.length > 0);
const crosses = vi.fn(async () => false);
let session: { id: string } | null = null;

vi.mock('@/lib/rate-limit', () => ({ enforceRateLimit: async () => null }));
vi.mock('@/lib/observability', () => ({ captureException: vi.fn() }));
vi.mock('@/lib/test-accounts', () => ({ crossesTestBoundary: () => crosses() }));
vi.mock('@/lib/supabase/server-rsc', () => ({
  createRSCClient: async () => ({ auth: { getUser: async () => ({ data: { user: session } }) }, rpc: viewRpc }),
}));
vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { user_id: 'creator' } }) }) }) }),
  }),
}));
vi.mock('@/lib/profile-visits', async (original) => ({
  ...(await original<typeof import('@/lib/profile-visits')>()),
  recordProfileVisit: (o: unknown) => record(o),
}));

import { POST } from '@/app/api/creators/[username]/visit/route';

const open = () =>
  POST(
    new Request('https://staging.influnet.io/api/creators/asha/visit', {
      method: 'POST',
      // As the page sends it from influnet.io.
      headers: { 'content-type': 'text/plain', 'user-agent': 'Mozilla/5.0 (Macintosh) Safari/604.1' },
      body: JSON.stringify({ visitor: 'a1b2c3d4e5f6a7b8c9d0', ref: '' }),
    }),
    { params: Promise.resolve({ username: 'asha' }) },
  );

describe('opening a creator profile', () => {
  beforeEach(() => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-key';
    session = null;
    crosses.mockResolvedValue(false);
    viewRpc.mockClear();
    record.mockClear();
  });

  it('counts every open by someone signed out', async () => {
    await open();
    await open();
    expect(record).toHaveBeenCalledTimes(2);
    expect(record).toHaveBeenLastCalledWith(expect.objectContaining({ viewerUserId: null, visitorId: 'a1b2c3d4e5f6a7b8c9d0' }));
    expect(viewRpc).not.toHaveBeenCalled();
  });

  it('names a signed-in visitor, every time', async () => {
    session = { id: 'brand' };
    await open();
    await open();
    expect(viewRpc).toHaveBeenCalledTimes(2);
    expect(record).toHaveBeenLastCalledWith(expect.objectContaining({ viewerUserId: 'brand' }));
  });

  it('counts the creator opening their own link, without naming them', async () => {
    session = { id: 'creator' };
    await open();
    expect(viewRpc).not.toHaveBeenCalled();
    expect(record).toHaveBeenCalledWith(expect.objectContaining({ viewerUserId: null }));
  });

  it('never names a test account on a real profile', async () => {
    session = { id: 'tester' };
    crosses.mockResolvedValue(true);
    await open();
    expect(viewRpc).not.toHaveBeenCalled();
    expect(record).toHaveBeenCalledWith(expect.objectContaining({ viewerUserId: null }));
  });
});

describe('linkViews', () => {
  const base: LinkVisitSummary = { window_days: 30, guests: 3, members: 2, today: 1, opens: 9, sources: [], devices: [], recent: [] };
  it('adds up opens, and falls back to people on an older server', () => {
    expect(linkViews({ ...base, member_opens: 5, views: 14 })).toEqual({ total: 14, members: 5, guests: 9 });
    expect(linkViews(base)).toEqual({ total: 5, members: 2, guests: 3 });
  });
});
