import { describe, expect, it } from 'vitest';
import { SOCIAL_NETWORKS, bioText, followerRank, followerRankLabel, ownershipGuide, socialHandleKey } from '@influnet/core';
import { profileProvesUsername } from '@/lib/verification-ownership';
import { parseChannelAbout } from '@/lib/youtube';
import { getSocialHandler } from '@/lib/social';

describe('ownershipGuide', () => {
  it('covers every network a creator can add, or it could never become public', () => {
    for (const n of SOCIAL_NETWORKS) expect(ownershipGuide(n.key)?.steps.length, n.key).toBeGreaterThan(0);
  });
  it('has nothing for a network we do not offer', () => {
    expect(ownershipGuide('tiktok')).toBeUndefined();
    expect(ownershipGuide('nonsense')).toBeUndefined();
  });
});

describe('socialHandleKey', () => {
  it('gives one spelling per account', () => {
    expect(socialHandleKey('instagram', '@Priya')).toBe('priya');
    expect(socialHandleKey('instagram', 'https://instagram.com/Priya/')).toBe('priya');
    expect(socialHandleKey('instagram', '  ')).toBeNull();
  });
});

describe('profileProvesUsername', () => {
  const link = 'https://influnet.io/priya';
  it('takes the link from the links field on every network', () => {
    for (const p of ['instagram', 'youtube', 'facebook', 'twitter', 'linkedin']) {
      expect(profileProvesUsername(p, { links: [link] }, 'priya'), p).toBe(true);
    }
  });
  it('takes it from the bio text everywhere but Instagram', () => {
    expect(profileProvesUsername('linkedin', { biography: `Work with me: ${link}` }, 'priya')).toBe(true);
    expect(profileProvesUsername('instagram', { biography: link }, 'priya')).toBe(false);
  });
  it("refuses somebody else's link, a longer name and the same name on another site", () => {
    expect(profileProvesUsername('facebook', { links: ['https://influnet.io/rahul'] }, 'priya')).toBe(false);
    expect(profileProvesUsername('facebook', { links: ['https://influnet.io/priya2'] }, 'priya')).toBe(false);
    expect(profileProvesUsername('facebook', { links: ['https://linktr.ee/priya'] }, 'priya')).toBe(false);
    expect(profileProvesUsername('facebook', { links: [], biography: null }, 'priya')).toBe(false);
  });
});

describe('parseChannelAbout', () => {
  const page = (data: unknown) => `<script>var ytInitialData = ${JSON.stringify(data)};</script>`;
  it("reads the owner's links and unwraps YouTube's redirect", () => {
    const about = parseChannelAbout(page({
      metadata: { channelMetadataRenderer: { title: 'Priya', description: 'Food' } },
      onResponseReceivedEndpoints: [{ x: { aboutChannelViewModel: { links: [
        { channelExternalLinkViewModel: { link: { content: 'influnet.io/priya' } } },
        { nav: { urlEndpoint: { url: 'https://www.youtube.com/redirect?q=https%3A%2F%2Fexample.com%2Fa' } } },
      ] } } }],
    }));
    expect(about?.links).toEqual(['https://influnet.io/priya', 'https://example.com/a']);
  });
  it('ignores links elsewhere on the page, such as a comment or a recommended video', () => {
    const about = parseChannelAbout(page({
      metadata: { channelMetadataRenderer: { title: 'Priya', description: '' } },
      contents: { urlEndpoint: { url: 'https://influnet.io/thief' } },
    }));
    expect(about?.links).toEqual([]);
  });
  it('is null for a page that is not a channel', () => expect(parseChannelAbout('<html></html>')).toBeNull());
});

describe('rank and handlers', () => {
  it('accepts only the three ranks', () => {
    expect([1, 5, 10, 2, null, '5'].map(followerRank)).toEqual([1, 5, 10, null, null, null]);
    expect(followerRankLabel(5)).toBe('Top 5% on Influnet');
  });
  it('knows LinkedIn', () => expect(getSocialHandler('linkedin')?.supported).toBe(true));
});

describe('the ready-made bio text', () => {
  const profile = { links: [], biography: bioText('https://staging.influnet.io/priya') };
  it('proves the account where a bio counts, for that creator only', () => {
    expect(profileProvesUsername('youtube', profile, 'priya')).toBe(true);
    expect(profileProvesUsername('youtube', profile, 'priy')).toBe(false);
  });
  it('does not replace the Links box on Instagram', () => {
    expect(profileProvesUsername('instagram', profile, 'priya')).toBe(false);
  });
  it('fits an Instagram bio with room to spare', () => expect(profile.biography.length).toBeLessThan(100));
});
