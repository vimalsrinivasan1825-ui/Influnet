import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AudienceSchema, BroadcastCreateSchema } from '@/lib/broadcast-schema';
import { BROADCAST_LINKS } from '@/lib/broadcast-links';
import { appPath } from '@/lib/phone-app';
import { fitWidth } from '@/lib/broadcast-image';

// A plain string path: a typed import would bring the app's own global types in here.
const APP_LINKS: string = '../../../mobile/lib/notification-link';

const base = { name: 'n', kind: 'announcement', title: 't', body: 'b', channels: ['push'] };

describe('sending a broadcast in groups', () => {
  it('accepts a group size and refuses gaps shorter than the timer', () => {
    expect(BroadcastCreateSchema.safeParse({ ...base, group_size: 50, group_minutes: 30 }).success).toBe(true);
    expect(BroadcastCreateSchema.safeParse({ ...base, group_size: null }).success).toBe(true);
    expect(BroadcastCreateSchema.safeParse({ ...base, group_size: 0 }).success).toBe(false);
    expect(BroadcastCreateSchema.safeParse({ ...base, group_size: 50, group_minutes: 1 }).success).toBe(false);
  });
  it('can reach only test accounts, or creators with few works', () => {
    expect(AudienceSchema.safeParse({ role: 'influencer', test_users: true, works_below: 3 }).success).toBe(true);
  });
});

describe('broadcast pictures', () => {
  it('shrinks to phone width and never enlarges', () => {
    expect(fitWidth(2160, 2700)).toEqual({ width: 1080, height: 1350 });
    expect(fitWidth(800, 1000)).toEqual({ width: 800, height: 1000 });
  });
});

describe('the "Add my work" button', () => {
  it('opens the form in the app, and leaves plain settings alone', async () => {
    const { toMobileHref } = await import(/* @vite-ignore */ APP_LINKS);
    expect(toMobileHref('/dashboard/settings?add=work')).toBe('/portfolio/add');
    expect(toMobileHref('/dashboard/settings')).toBe('/settings');
  });
});

describe('every screen a broadcast can open', () => {
  it.each(BROADCAST_LINKS.map((l) => [l.path] as [string]))('%s is real in the app, on a phone browser and on a computer', async (path) => {
    const { toMobileHref } = await import(/* @vite-ignore */ APP_LINKS);
    const url = new URL(path, 'https://influnet.test');
    const screen = toMobileHref(path) as string | null;
    expect(screen).toBeTruthy();
    const app = new URL('../../../mobile/app', import.meta.url).pathname;
    expect([`${screen}.tsx`, `${screen}/index.tsx`, `/(tabs)${screen}.tsx`].some((f) => existsSync(app + f)), `app screen ${screen}`).toBe(true);
    // next.config sends /dashboard/verification to settings before anything else sees it.
    const web = url.pathname === '/dashboard/verification' ? new URL('/dashboard/settings?show=bio', url) : url;
    expect(appPath(web.pathname, web.searchParams)).toBe(screen);
    expect(existsSync(new URL(`../../src/app${web.pathname}/page.tsx`, import.meta.url))).toBe(true);
  });
});
