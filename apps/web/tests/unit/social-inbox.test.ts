import { describe, expect, it } from 'vitest';
import {
  SOCIAL_NETWORKS, countsAsUpdate, inboxBucket, inboxTotal, normalizeSocialHandle, parseCount, shortCount, socialNetwork, socialProfileUrl, totalFollowers, linkedAudience,
} from '@influnet/core';
import { deviceName, endedBody } from '@/lib/account-sessions';

describe('social accounts', () => {
  it('reads names and links the same way', () => {
    expect(normalizeSocialHandle('instagram', ' @some.creator ')).toBe('some.creator');
    expect(normalizeSocialHandle('twitter', 'https://x.com/some_creator?s=20')).toBe('some_creator');
    expect(normalizeSocialHandle('telegram', 't.me/channelname')).toBe('channelname');
  });
  it("refuses another site's link", () => {
    expect(normalizeSocialHandle('linkedin', 'https://youtube.com/@someone')).toBeNull();
    expect(normalizeSocialHandle('instagram', '')).toBeNull();
  });
  it('gives every network a link on its own site', () => {
    for (const n of SOCIAL_NETWORKS) {
      const url = new URL(socialProfileUrl(n.key, 'someone')!);
      expect(url.protocol).toBe('https:');
      expect(n.hosts).toContain(url.hostname.replace(/^www\./, ''));
    }
  });
  it('offers only the networks that are switched on', () => {
    expect(SOCIAL_NETWORKS.map((n) => n.key)).toEqual(['instagram', 'youtube', 'facebook', 'twitter', 'threads', 'linkedin']);
    expect(socialNetwork('tiktok')).toBeUndefined();
  });
  it('parses and prints counts', () => {
    expect(parseCount('12.5K')).toBe(12500);
    expect(parseCount('1,25,000')).toBe(125000);
    expect(parseCount('lots')).toBeNull();
    expect(shortCount(12500)).toBe('12.5K');
    // Every linked account, once each, with the profile's own number as a fallback.
    expect(linkedAudience([{ platform: 'instagram', followers: 100 }, { platform: 'youtube', followers: null }, { platform: 'facebook', followers: 5 }], { instagram: 90, youtube: 20 })).toBe(125);
    expect(linkedAudience([], { instagram: null })).toBeNull();
    expect(totalFollowers([{ followers: 10 }, { followers: null }, { followers: 5 }])).toBe(15);
  });
});

describe('inbox', () => {
  it('puts people first and platform notices second', () => {
    expect(inboxBucket('collab_request')).toBe('primary');
    expect(inboxBucket('project_stage')).toBe('primary');
    for (const t of ['profile_view', 'nudge', 'announcement', 'something_new', null]) expect(inboxBucket(t)).toBe('secondary');
  });
  it('counts nothing twice, and never a request a brand is waiting on', () => {
    expect(countsAsUpdate('message')).toBe(false);
    expect(countsAsUpdate('project_stage')).toBe(true);
    expect(inboxTotal({ updates: 2, messages: 3, pendingRequests: 4, isCreator: true })).toBe(9);
    expect(inboxTotal({ updates: 2, messages: 3, pendingRequests: 4, isCreator: false })).toBe(5);
  });
});

describe('login limits', () => {
  it('names devices', () => {
    expect(deviceName('android', 'okhttp')).toBe('Android app');
    expect(deviceName('web', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36')).toBe('Chrome on Mac');
    expect(deviceName('web', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Version/18.0 Mobile Safari/604.1')).toBe('Safari on iPhone');
    expect(deviceName('unknown', null)).toBeNull();
  });
  it('only tells a client to sign out when we ended the login', () => {
    expect(endedBody('replaced').code).toBe('session_replaced');
    expect(endedBody('removed').code).toBe('session_removed');
    expect(endedBody(null)).toEqual({ error: 'Unauthorized' });
    expect(endedBody('signed_out').code).toBeUndefined();
  });
});
