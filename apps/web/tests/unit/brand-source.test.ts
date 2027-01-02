import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { HOW_IT_WORKS, androidLink, appLink, creatorFromInstall, playStoreLink } from '@influnet/core';
import { canHaveApp, creatorInNext } from '@/lib/open-app';

const ID = '11111111-2222-4333-8444-555555555555';
const read = (p: string) => readFileSync(resolve(__dirname, '../../../..', p), 'utf8');

describe('the creator is not lost on the way into the app', () => {
  it('goes through Google Play and back', () => {
    const referrer = new URL(playStoreLink('Priya_1')).searchParams.get('referrer');
    expect(creatorFromInstall(referrer)).toBe('priya_1');
    expect(creatorFromInstall(encodeURIComponent(referrer!))).toBe('priya_1');
  });

  it('takes nothing from an ordinary or a made-up install', () => {
    for (const r of [null, '', 'utm_source=google-play&utm_medium=organic', 'creator=', 'creator=../admin', 'creator=a%20b', '%E0%A4%A']) {
      expect(creatorFromInstall(r)).toBeNull();
    }
  });

  it('opens the app on the creator, with the store behind it', () => {
    expect(appLink('priya')).toBe('influnet://work-with/priya');
    const link = androidLink('priya');
    expect(link).toMatch(/^intent:\/\/work-with\/priya#Intent;scheme=influnet;package=com\.influnet\.app;/);
    expect(decodeURIComponent(/browser_fallback_url=([^;]+)/.exec(link)![1])).toBe(playStoreLink('priya'));
    expect(androidLink('x;end#')).not.toContain('work-with');
  });

  it('reads the creator only from their own request form', () => {
    expect(creatorInNext(`/dashboard/requests/new?to=${ID}`)).toBe(ID);
    for (const n of [null, '/dashboard', `/evil?to=${ID}`, `//x.com/dashboard/requests/new?to=${ID}`, '/dashboard/requests/new?to=me']) {
      expect(creatorInNext(n)).toBeNull();
    }
  });

  it('offers the app on phones and tablets only', () => {
    expect(canHaveApp('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) Instagram 350')).toBe(true);
    expect(canHaveApp('Mozilla/5.0 (Linux; Android 15; Pixel) Mobile')).toBe(true);
    expect(canHaveApp('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)')).toBe(false);
  });
});

describe('a business signs up short and lands on the creator', () => {
  const app = read('apps/mobile/app/(auth)/signup/business.tsx');
  it('asks no address, budget or GST before the account exists', () => {
    for (const f of [app, read('apps/web/src/app/signup/business/page.tsx')]) expect(f).not.toMatch(/registeredAddress|marketingBudget|gstNumber/);
  });
  it('ends on the creator question', () => expect(app).toContain("pathname: '/brought-by'"));
});

it('never says Influnet hands out projects, and starts with the creator’s link', () => {
  expect(HOW_IT_WORKS.creator[0].title).toMatch(/your link/);
  expect(JSON.stringify(HOW_IT_WORKS)).not.toMatch(/brands are waiting|we find you/i);
});
