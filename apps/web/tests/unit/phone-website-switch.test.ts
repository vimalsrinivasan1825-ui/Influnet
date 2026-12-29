import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const state = vi.hoisted(() => ({ on: true }));
vi.mock('@/lib/feature-flags', () => ({ vendorEnabled: (key: string) => key !== 'phone_website' || state.on }));
vi.mock('@supabase/ssr', () => ({ createServerClient: () => ({ auth: { getUser: async () => ({ data: { user: null } }) } }) }));

import { proxy } from '@/proxy';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1';
const goes = async (path: string) => {
  const res = await proxy(new NextRequest(`https://influnet.test${path}`, { headers: { 'user-agent': IPHONE } }));
  const to = res.headers.get('location');
  return to && new URL(to).pathname;
};

describe('the phone website switch', () => {
  beforeEach(() => {
    process.env.WEB_PHONE_APP = '1';
    state.on = true;
  });
  it('on: phones get the app', async () => {
    expect(await goes('/login')).toBe('/m/login');
    expect(await goes('/m/login')).toBeNull();
  });
  it('off: phones get the website, and nobody is left inside the app or sent in a circle', async () => {
    state.on = false;
    expect(await goes('/login')).toBeNull();
    expect(await goes('/m/projects/12')).toBe('/dashboard');
    expect(await goes('/dashboard')).toBe('/login');
    expect(await goes('/m/_expo/static/js/web/entry.js')).toBeNull();
  });
});
