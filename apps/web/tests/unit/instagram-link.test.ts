/**
 * The answer about a creator's link (lib/instagram-link.ts).
 * The rule under test: anything unclear is "unknown", never "missing".
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { judgeLink, type LinkExpectation } from '@/lib/instagram-link';
import { mapApifyProfile } from '@/lib/apify-instagram';
import { getInstagramUser as hikerUser, type HikerInstagramUser } from '@/lib/hikerapi';

const expected: LinkExpectation = { handle: 'priya.ig', instagramId: null, username: 'priya' };

function profile(over: Partial<HikerInstagramUser> = {}): HikerInstagramUser {
  return {
    pk: '100', username: 'priya.ig', fullName: null, followerCount: 500, followingCount: 1,
    mediaCount: 3, isVerified: false, isPrivate: false, isBusiness: false, biography: null,
    externalUrl: null, externalUrls: [], linksKnown: true, publicEmail: null, categoryName: null,
    ...over,
  };
}

const judge = (over: Partial<HikerInstagramUser> = {}, exp: Partial<LinkExpectation> = {}) =>
  judgeLink(profile(over), { ...expected, ...exp });

describe('present', () => {
  it.each([
    'https://influnet.io/priya',
    'influnet.io/priya',
    'https://www.influnet.io/Priya/',
    'https://staging.influnet.io/priya?utm_source=ig',
    'https://influnet.io/c/priya',
    'https://l.instagram.com/?u=https%3A%2F%2Finflunet.io%2Fpriya&e=x',
  ])('%s', (link) => {
    expect(judge({ externalUrls: [link] }).result).toBe('present');
  });

  it('finds ours when it is the last of several links', () => {
    expect(judge({ externalUrls: ['https://a.example', 'https://b.example', 'https://influnet.io/priya'] }).result)
      .toBe('present');
  });

  it('counts a link we can see even when the list may be incomplete', () => {
    expect(judge({ externalUrls: ['https://influnet.io/priya'], linksKnown: false }).result).toBe('present');
  });

  it('follows a renamed account by its number', () => {
    const answer = judge({ username: 'priya.new', externalUrls: ['https://influnet.io/priya'] }, { instagramId: '100' });
    expect(answer).toEqual({ result: 'present', reason: 'link_found', instagramId: '100' });
  });
});

describe('missing', () => {
  it('no links at all on a public profile that was read', () => {
    expect(judge()).toEqual({ result: 'missing', reason: 'links_checked', instagramId: '100' });
  });

  it('a longer username is somebody else', () => {
    expect(judge({ externalUrls: ['https://influnet.io/priyanka'] }).result).toBe('missing');
    expect(judge({ externalUrls: ['https://influnet.io/c/priyanka'] }).result).toBe('missing');
  });

  it('our username on another site does not count', () => {
    expect(judge({ externalUrls: ['https://example.com/priya'] }).result).toBe('missing');
  });

  it('a link typed in the bio is counted apart', () => {
    expect(judge({ biography: 'food | influnet.io/priya' }))
      .toMatchObject({ result: 'missing', reason: 'bio_text_only' });
  });
});

describe('old link', () => {
  it('a previous username', () => {
    expect(judge({ externalUrls: ['https://influnet.io/priya_old'] }, { previousUsernames: ['priya_old'] }))
      .toMatchObject({ result: 'old_link', reason: 'previous_username' });
  });

  it('is not claimed when the list may be incomplete', () => {
    expect(judge(
      { externalUrls: ['https://influnet.io/priya_old'], linksKnown: false },
      { previousUsernames: ['priya_old'] },
    ).result).toBe('unknown');
  });

  it('ignores a previous name that equals the current one', () => {
    expect(judge({}, { previousUsernames: ['priya', null] }).result).toBe('missing');
  });
});

describe('cannot tell', () => {
  it('not found', () => {
    expect(judgeLink(null, expected)).toMatchObject({ result: 'unknown', reason: 'not_found' });
  });

  it.each([
    ['private', { isPrivate: true }, 'private'],
    ['private with our link on it', { isPrivate: true, externalUrls: ['https://influnet.io/priya'] }, 'private'],
    ['another account', { username: 'someone' }, 'wrong_account'],
    ['no username back', { username: null }, 'wrong_account'],
    ['no links field', { linksKnown: false }, 'no_links_field'],
    ['links field never mentioned', { linksKnown: undefined }, 'no_links_field'],
    ['an empty profile', { followerCount: null }, 'no_numbers'],
  ] as const)('%s', (_name, over, reason) => {
    expect(judge(over as Partial<HikerInstagramUser>)).toMatchObject({ result: 'unknown', reason });
  });

  it('a reused name: same handle, different account number', () => {
    expect(judge({ pk: '999' }, { instagramId: '100' }))
      .toMatchObject({ result: 'unknown', reason: 'wrong_account', instagramId: null });
  });

  it('no usable Influnet username', () => {
    expect(judge({}, { username: '' }).reason).toBe('no_username');
    expect(judge({}, { username: 'ab' }).reason).toBe('no_username');
  });
});

describe('what the providers report', () => {
  const item = { id: '1', username: 'priya.ig', followersCount: 10 };

  it('Apify: an empty list means no links', () => {
    expect(mapApifyProfile({ ...item, externalUrls: [] })).toMatchObject({ externalUrls: [], linksKnown: true });
  });

  it('Apify: a missing field means we do not know', () => {
    expect(mapApifyProfile(item)).toMatchObject({ externalUrls: [], linksKnown: false });
    expect(mapApifyProfile({ ...item, externalUrl: 'https://a.example' }).linksKnown).toBe(false);
  });

  it('Apify: a link without an address means we do not know', () => {
    expect(mapApifyProfile({ ...item, externalUrls: [{ lynx_url: 'https://l.instagram.com/?u=x' }] }).linksKnown)
      .toBe(false);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('HikerAPI gives one field, so it can never say a link is gone', async () => {
    vi.stubEnv('HIKERAPI_ACCESS_KEY', 'test-key');
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ pk: 1, username: 'priya.ig', follower_count: 5 }))));
    const user = await hikerUser('priya.ig');
    expect(user?.linksKnown).toBe(false);
    expect(judgeLink(user, expected)).toMatchObject({ result: 'unknown', reason: 'no_links_field' });
  });
});
