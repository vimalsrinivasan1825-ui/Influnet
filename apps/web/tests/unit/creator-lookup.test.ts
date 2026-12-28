import { describe, expect, it } from 'vitest';
import { addLookup, LOOKUP_HISTORY_MAX, parseLookups } from '@influnet/core';
import { findCreatorIds } from '@/lib/creator-lookup';

/** Answers each table with fixed rows and records the filters used. */
function fakeAdmin(rows: { name?: string; claim?: string; handle?: string }) {
  const calls: unknown[][] = [];
  const from = (table: string) => {
    let cols = '';
    const answer = () => {
      if (table === 'social_account_claims') return rows.claim ? [{ user_id: rows.claim }] : [];
      if (cols === 'user_id') return rows.name ? [{ user_id: rows.name }] : [];
      return [{ instagram_handle: rows.handle }];
    };
    const q: any = {
      select: (c: string) => ((cols = c), q),
      eq: (...a: unknown[]) => (calls.push([table, ...a]), q),
      ilike: (...a: unknown[]) => (calls.push([table, ...a]), q),
      limit: async () => ({ data: answer(), error: null }),
      maybeSingle: async () => ({ data: answer()[0], error: null }),
    };
    return q;
  };
  return { admin: { from } as any, calls };
}

const want = { username: 'priya_s', instagram: 'priya_s' };

describe('findCreatorIds', () => {
  it('asks only for proven Instagram names, and matches usernames exactly', async () => {
    const { admin, calls } = fakeAdmin({ name: 'a' });
    expect(await findCreatorIds(admin, want)).toEqual([{ userId: 'a', matchedBy: 'username' }]);
    expect(calls).toContainEqual(['social_account_claims', 'status', 'verified']);
    expect(calls).toContainEqual(['influencer_profiles', 'username', 'priya\\_s']);
  });

  it('returns both people when a word is one username and another Instagram name', async () => {
    const { admin } = fakeAdmin({ name: 'a', claim: 'b', handle: '@Priya_S' });
    expect((await findCreatorIds(admin, want)).map((m) => m.userId)).toEqual(['a', 'b']);
  });

  it('lists one person once', async () => {
    const { admin } = fakeAdmin({ name: 'a', claim: 'a', handle: 'priya_s' });
    expect(await findCreatorIds(admin, want)).toHaveLength(1);
  });

  it('ignores a proven name the creator has since replaced', async () => {
    const { admin } = fakeAdmin({ claim: 'b', handle: 'new_name' });
    expect(await findCreatorIds(admin, want)).toEqual([]);
  });
});

describe('recent searches', () => {
  const e = (id: string, avatarUrl?: string) => ({ userId: id, username: id, name: id, avatarUrl });

  it('puts the latest first, once, keeping a known picture', () => {
    const list = addLookup(addLookup(addLookup([], e('a', 'pic')), e('b')), e('a'));
    expect(list.map((x) => x.userId)).toEqual(['a', 'b']);
    expect(list[0].avatarUrl).toBe('pic');
  });

  it('is capped, and survives bad stored text', () => {
    let list = parseLookups('nonsense');
    for (let i = 0; i < 15; i++) list = addLookup(list, e(`u${i}`));
    expect(list).toHaveLength(LOOKUP_HISTORY_MAX);
    expect(parseLookups('[null,{"userId":1}]')).toEqual([]);
  });
});
