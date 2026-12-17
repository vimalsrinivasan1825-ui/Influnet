import { describe, it, expect } from 'vitest';
import { profileOrigin } from '@influnet/core';
import { profileSiteRedirect } from '@/lib/profile-redirect';

const go = (path: string, over: Partial<Parameters<typeof profileSiteRedirect>[0]> = {}) =>
  profileSiteRedirect({
    url: new URL(path, 'http://0.0.0.0:8080'),
    method: 'GET',
    host: 'staging.influnet.io',
    cookieNames: [],
    isRsc: false,
    ...over,
  })?.toString() ?? null;

describe('profileOrigin', () => {
  it('gives the live app the influnet.io address', () => {
    expect(profileOrigin('https://staging.influnet.io/')).toBe('https://influnet.io');
  });
  it('leaves every other origin alone', () => {
    expect(profileOrigin('https://dev.influnet.io')).toBe('https://dev.influnet.io');
    expect(profileOrigin('http://localhost:3000')).toBe('http://localhost:3000');
  });
});

describe('profileSiteRedirect', () => {
  it('forwards an old profile link, keeping the query', () => {
    expect(go('/Priya?utm_source=ig')).toBe('https://influnet.io/priya?utm_source=ig');
    expect(go('/c/priya')).toBe('https://influnet.io/priya');
  });
  it("never sends the marketing site's own fetch back", () => {
    expect(go('/priya?_via=site')).toBeNull();
    expect(go('/priya', { host: 'site.azurewebsites.net' })).toBeNull();
  });
  it('leaves signed-in visitors and the mobile app where they are', () => {
    expect(go('/priya', { cookieNames: ['sb-abc-auth-token.0'] })).toBeNull();
    expect(go('/priya?app=1')).toBeNull();
    expect(go('/priya', { isRsc: true })).toBeNull();
  });
  it('ignores pages, deeper paths and writes', () => {
    for (const p of ['/', '/login', '/signup', '/dashboard', '/priya/media-kit', '/vf/abc']) {
      expect(go(p)).toBeNull();
    }
    expect(go('/priya', { method: 'POST' })).toBeNull();
  });
});
