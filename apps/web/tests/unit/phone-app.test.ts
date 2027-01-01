import { describe, expect, it } from 'vitest';
import { isAppFile, isPhone, phoneAppRedirect, type PhoneRequest } from '@/lib/phone-app';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1';
const ANDROID = 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36';
const TABLET = 'Mozilla/5.0 (Linux; Android 15; SM-X910) AppleWebKit/537.36 Chrome/131.0 Safari/537.36';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0 Safari/537.36';

const go = (path: string, over: Partial<PhoneRequest> = {}) =>
  phoneAppRedirect({ on: true, url: new URL(path, 'https://influnet.test'), method: 'GET', userAgent: IPHONE, view: undefined, isRsc: false, signedIn: true, ...over });

describe('who gets the app', () => {
  it('phones, not tablets or computers', () => {
    expect([IPHONE, ANDROID, TABLET, MAC, null].map(isPhone)).toEqual([true, true, false, false, false]);
  });
  it('nobody while it is switched off', () => {
    expect(go('/dashboard', { on: false })).toBeNull();
  });
  it('leaves computers, form posts and page-to-page fetches alone', () => {
    expect(go('/dashboard/projects/12', { userAgent: MAC })).toBeNull();
    expect(go('/dashboard/projects/12', { method: 'POST' })).toBeNull();
    expect(go('/dashboard/projects/12', { isRsc: true })).toBeNull();
  });
  it('leaves public pages, the api and admin alone', () => {
    for (const p of ['/', '/souravjoshi', '/legal', '/pay/12', '/api/projects', '/dashboard/admin/users', '/messy']) expect(go(p), p).toBeNull();
  });
  it('leaves the console’s preview of the app alone, on any screen', () => {
    for (const over of [{ userAgent: MAC }, { userAgent: IPHONE }, { signedIn: false }, { view: 'desktop' }]) expect(go('/m/first-collab/preview', over)).toBeNull();
  });
  it('can be asked for or refused by hand', () => {
    expect(go('/dashboard?view=desktop')).toBeNull();
    expect(go('/dashboard', { view: 'desktop' })).toBeNull();
    expect(go('/dashboard?view=phone', { view: 'desktop' })).toBe('/m/home');
    expect(go('/dashboard?view=phone', { userAgent: MAC })).toBe('/m/home');
  });
});

describe('a website address on a phone', () => {
  it.each([
    ['/dashboard', '/m/home'],
    ['/dashboard/projects/12', '/m/projects/12'],
    ['/dashboard/projects/12?stage=x', '/m/projects/12'],
    ['/dashboard/projects/external/ab', '/m/external-project?id=ab'],
    ['/dashboard/messages?conv=c1', '/m/conversations/c1'],
    ['/dashboard/requests?id=r1', '/m/requests/r1'],
    ['/dashboard/campaigns/c1', '/m/campaigns/c1'],
    ['/dashboard/billing', '/m/billing'],
    ['/dashboard/business-check', '/m/business-verification'],
    ['/signup', '/m/signup'],
    ['/signup/influencer', '/m/signup/creator'],
    ['/signup/business', '/m/signup/business'],
  ])('%s opens %s', (from, to) => expect(go(from)).toBe(to));

  it('keeps a sign-up that must end somewhere else on the website', () => {
    expect(go('/signup/influencer?next=/dashboard/campaigns/c1', { signedIn: false })).toBeNull();
  });
  it('asks to sign in first, then goes where the link pointed', () => {
    expect(go('/dashboard/projects/12', { signedIn: false })).toBe('/m/login?next=%2Fprojects%2F12');
    expect(go('/m/projects/12', { signedIn: false })).toBe('/m/login?next=%2Fprojects%2F12');
    expect(go('/login?next=/dashboard/projects/12', { signedIn: false })).toBe('/m/login?next=%2Fprojects%2F12');
    expect(go('/m/login?next=%2Fprojects%2F12')).toBe('/m/projects/12');
  });
  it('never sends anyone to another site', () => {
    for (const bad of ['https://evil.test', '//evil.test', '/\\evil.test']) {
      const q = encodeURIComponent(bad);
      expect(go(`/login?next=${q}`, { signedIn: false })).toBe('/m/login');
      expect(go(`/m/login?next=${q}`)).toBe('/m/home');
    }
  });
});

describe('an app address on a computer', () => {
  it.each([
    ['/m', '/dashboard'],
    ['/m/projects/12', '/dashboard/projects/12'],
    ['/m/conversations/c1', '/dashboard/messages?conv=c1'],
    ['/m/creator/souravjoshi', '/souravjoshi'],
    ['/m/login', '/login'],
  ])('%s opens %s', (from, to) => expect(go(from, { userAgent: MAC })).toBe(to));
});

describe("the app's own files", () => {
  it('are never redirected', () => {
    for (const f of ['/m/_expo/static/js/web/entry-1.js', '/m/assets/a/b.webp', '/m/favicon.ico']) {
      expect(isAppFile(f)).toBe(true);
      expect(go(f, { signedIn: false, userAgent: MAC })).toBeNull();
    }
  });
});
