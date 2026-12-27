import { describe, expect, it, vi, beforeEach } from 'vitest';

const rpc = vi.fn();
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ rpc }) }));

import { isBotUserAgent, isVisitorId, recordProfileVisit, visitDevice, visitSource } from '@/lib/profile-visits';

describe('profile visits', () => {
  beforeEach(() => {
    rpc.mockReset();
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-key';
  });

  it('treats crawlers, previews and a missing user agent as bots', () => {
    expect(isBotUserAgent(null)).toBe(true);
    expect(isBotUserAgent('facebookexternalhit/1.1')).toBe(true);
    expect(isBotUserAgent('Mozilla/5.0 (compatible; Googlebot/2.1)')).toBe(true);
    expect(isBotUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1')).toBe(false);
  });

  it('accepts only a plain browser id', () => {
    expect(isVisitorId('a1b2c3d4e5f6a7b8c9d0')).toBe(true);
    expect(isVisitorId('short')).toBe(false);
    expect(isVisitorId('has spaces and ; semicolons here')).toBe(false);
    expect(isVisitorId(42)).toBe(false);
  });

  it('never counts the owner', async () => {
    const ok = await recordProfileVisit({ profileUserId: 'u1', viewerUserId: 'u1', visitorId: null });
    expect(ok).toBe(false);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('keys a signed-in visitor by user id and a signed-out one by a hashed id', async () => {
    rpc.mockResolvedValue({ data: true, error: null });
    await recordProfileVisit({ profileUserId: 'p', viewerUserId: 'v', visitorId: null });
    expect(rpc).toHaveBeenLastCalledWith('record_profile_visit', {
      p_profile_user_id: 'p', p_visitor_key: 'v', p_visitor_user_id: 'v', p_source: null, p_device: null,
    });

    await recordProfileVisit({ profileUserId: 'p', viewerUserId: null, visitorId: 'a1b2c3d4e5f6a7b8c9d0' });
    const key = rpc.mock.lastCall![1].p_visitor_key as string;
    expect(key).toMatch(/^anon:[0-9a-f]{32}$/);
    expect(key).not.toContain('a1b2c3d4e5f6a7b8c9d0');
  });

  it('records nothing for a signed-out visitor without an id', async () => {
    expect(await recordProfileVisit({ profileUserId: 'p', viewerUserId: null, visitorId: null })).toBe(false);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('never throws when the database refuses', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'boom' } });
    await expect(
      recordProfileVisit({ profileUserId: 'p', viewerUserId: 'v', visitorId: null }),
    ).resolves.toBe(false);
  });

  const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148';

  it('names the app a visit came from, by its browser first and then the referrer', () => {
    expect(visitSource(`${IPHONE} Instagram 350.0.0`, '')).toBe('instagram');
    expect(visitSource(`${IPHONE} Barcelona 300.0`, 'https://www.instagram.com/')).toBe('threads');
    expect(visitSource(`${IPHONE} [FBAN/FBIOS;FBAV/480.0]`, null)).toBe('facebook');
    expect(visitSource(IPHONE, 'https://l.instagram.com/?u=x')).toBe('instagram');
    expect(visitSource(IPHONE, 'https://www.youtube.com/redirect')).toBe('youtube');
    expect(visitSource(IPHONE, 'https://t.co/abc')).toBe('twitter');
    expect(visitSource(IPHONE, 'https://www.google.co.in/')).toBe('search');
    expect(visitSource(IPHONE, 'android-app://com.linkedin.android/')).toBe('linkedin');
    expect(visitSource(IPHONE, 'https://influnet.io/')).toBe('influnet');
    expect(visitSource(IPHONE, 'https://notinstagram.com/')).toBe('other');
    expect(visitSource(IPHONE, '')).toBe('direct');
    expect(visitSource(IPHONE, 'not a url')).toBe('direct');
    expect(visitSource(null, { a: 1 })).toBe('direct');
  });

  it('tells phones, tablets and computers apart', () => {
    expect(visitDevice(IPHONE)).toBe('phone');
    expect(visitDevice('Mozilla/5.0 (Linux; Android 15; Pixel 9) Chrome/130 Mobile Safari/537.36')).toBe('phone');
    expect(visitDevice('Mozilla/5.0 (Linux; Android 15; SM-X710) Chrome/130 Safari/537.36')).toBe('tablet');
    expect(visitDevice('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/130')).toBe('computer');
  });
});
