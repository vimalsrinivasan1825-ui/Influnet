import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { NOT_USERNAMES, signedOutProfilePath } from '@/lib/public-profile/signed-out-route';

const ask = (path: string, over: Partial<Parameters<typeof signedOutProfilePath>[0]> = {}) =>
  signedOutProfilePath({
    url: new URL(`https://dev.influnet.io${path}`),
    method: 'GET',
    cookieNames: [],
    isRsc: false,
    ...over,
  });

describe('signedOutProfilePath', () => {
  it('serves the prerendered page to a plain signed-out visit', () => {
    expect(ask('/souravjoshi')).toBe('/public-profile/souravjoshi');
    expect(ask('/SouravJoshi/')).toBe('/public-profile/souravjoshi');
    // Shared links carry tracking params; influnet.io adds _via.
    expect(ask('/souravjoshi?utm_source=ig&_via=site')).toBe('/public-profile/souravjoshi');
    expect(ask('/souravjoshi', { cookieNames: ['ph_abc', '_ga'] })).toBe('/public-profile/souravjoshi');
  });

  it('keeps anyone with a login on the live page', () => {
    expect(ask('/souravjoshi', { cookieNames: ['sb-abc-auth-token'] })).toBeNull();
    expect(ask('/souravjoshi', { cookieNames: ['sb-abc-auth-token.0'] })).toBeNull();
  });

  it('keeps the app embed, previews, client navigations and writes on the live page', () => {
    for (const q of ['app=1', 'design=x', 'customize=1', 'mock=1', '_rsc=1']) {
      expect(ask(`/souravjoshi?${q}`)).toBeNull();
    }
    expect(ask('/souravjoshi', { isRsc: true })).toBeNull();
    expect(ask('/souravjoshi', { method: 'POST' })).toBeNull();
  });

  it('leaves everything that is not a username alone', () => {
    for (const p of ['/', '/login', '/dashboard', '/legal', '/ab', '/reset-password', '/robots.txt', '/souravjoshi/media-kit']) {
      expect(ask(p)).toBeNull();
    }
  });

  it('knows every top-level page that could pass for a username', () => {
    const pages = readdirSync(join(__dirname, '../../src/app'), { withFileTypes: true })
      .filter((d) => d.isDirectory() && /^[a-z0-9_]{3,30}$/i.test(d.name))
      .map((d) => d.name);
    expect(pages.filter((p) => !NOT_USERNAMES.has(p))).toEqual([]);
  });
});
