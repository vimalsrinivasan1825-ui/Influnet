/**
 * The free check: it rides on reads people already paid for, so it must never
 * throw, never write when there is nothing to check, and touch only its own two
 * database functions.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const rpc = vi.fn();
const from = vi.fn();
vi.mock('@/lib/service-client', () => ({ serviceRoleClient: () => ({ rpc, from }), privileged: (x: unknown) => x }));

import { checkLinkForFree } from '@/lib/instagram-link';
import type { HikerInstagramUser } from '@/lib/hikerapi';

const profile = {
  pk: '100', username: 'priya.ig', followerCount: 5, isPrivate: false, biography: null,
  externalUrls: ['https://influnet.io/priya'], linksKnown: true,
} as HikerInstagramUser;

const expectation = { handle: 'priya.ig', instagram_id: null, username: 'priya', previous: [null, null] };

beforeEach(() => {
  rpc.mockReset();
  from.mockReset();
});

describe('checkLinkForFree', () => {
  it('writes the answer for a verified creator', async () => {
    rpc.mockResolvedValueOnce({ data: expectation, error: null }).mockResolvedValueOnce({ data: 'ok', error: null });
    await checkLinkForFree('u1', profile, 'snapshot');
    expect(rpc.mock.calls.map((c) => c[0])).toEqual(['instagram_link_expect', 'instagram_link_record', 'instagram_link_take_news']);
    expect(rpc.mock.calls[1][1]).toMatchObject({
      p_user: 'u1', p_source: 'free', p_caller: 'snapshot', p_result: 'present', p_instagram_id: '100', p_cost_usd: 0,
    });
    expect(from).not.toHaveBeenCalled();
  });

  it('writes nothing when there is nothing to check (off, or not verified)', async () => {
    rpc.mockResolvedValueOnce({ data: null, error: null });
    await checkLinkForFree('u1', profile, 'reel');
    expect(rpc.mock.calls.map((c) => c[0])).toEqual(['instagram_link_expect']);
  });

  it('does not even ask without a profile', async () => {
    await checkLinkForFree('u1', null, 'reel');
    expect(rpc).not.toHaveBeenCalled();
  });

  it.each([
    ['the migration is not there', () => rpc.mockResolvedValue({ data: null, error: { message: 'no such function' } })],
    ['the database call rejects', () => rpc.mockRejectedValue(new Error('down'))],
    ['the client throws', () => rpc.mockImplementation(() => { throw new Error('boom'); })],
  ])('never throws when %s', async (_name, arrange) => {
    arrange();
    await expect(checkLinkForFree('u1', profile, 'snapshot')).resolves.toBeUndefined();
  });
});
