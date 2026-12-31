/** What the owner's control room counts, and what it must not write down. */
import { afterEach, describe, expect, it, vi } from 'vitest';

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn(async () => ({ error: null })) }));
vi.mock('@/lib/supabase/service', () => ({ serviceRoleClient: () => ({ rpc }) }));
const { consolePage, countAdminVisit, countRequest, flushTraffic, requestKind } = await import('@/lib/traffic-log');
const { deviceName } = await import('@/lib/device-name');

afterEach(() => rpc.mockClear());

describe('requestKind', () => {
  it('tells the apps, the website, the console and Claude apart', () => {
    expect(requestKind('/api/home', 'ios/1.0.2')).toBe('api_ios');
    expect(requestKind('/api/home', 'android/1.0.4')).toBe('api_android');
    expect(requestKind('/api/home', null)).toBe('api_other');
    expect(requestKind('/api/admin/tier', 'web/1')).toBe('admin');
    expect(requestKind('/api/mcp', null)).toBe('claude');
    expect(requestKind('/m/home', null)).toBe('phone_website');
    expect(requestKind('/creators', null)).toBe('website');
  });
  it('does not count the uptime monitor', () => expect(requestKind('/api/health', null)).toBeNull());
});

describe('consolePage', () => {
  it('keeps the page and drops the query and whose record it was', () => {
    expect(consolePage('https://x.io/dashboard/admin/users/8ebce613-8083-4e29-a3c4-32fd0bf1b37b?q=a@b.co')).toBe('/dashboard/admin/users/one');
    expect(consolePage('https://x.io/dashboard/admin/projects/123')).toBe('/dashboard/admin/projects/one');
  });
  it('writes nothing it does not recognise', () => {
    expect(consolePage('https://x.io/dashboard/admin/<script>')).toBe('other');
    expect(consolePage('nonsense')).toBe('other');
    expect(consolePage(null)).toBe('other');
  });
});

describe('flushTraffic', () => {
  it('writes one row per minute and page, once', async () => {
    const visit = { sessionId: '8ebce613-8083-4e29-a3c4-32fd0bf1b37b', userId: 'u', referer: 'https://x.io/dashboard/admin/health' };
    vi.useFakeTimers({ now: new Date('2026-12-31T05:00:10Z') });
    countRequest('admin');
    countRequest('admin');
    countAdminVisit(visit);
    countAdminVisit(visit);
    countAdminVisit({ ...visit, sessionId: undefined });
    vi.useRealTimers();
    await flushTraffic();
    await flushTraffic();
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith('record_traffic', {
      p_traffic: [{ minute: '2026-12-31T05:00:00.000Z', kind: 'admin', requests: 2 }],
      p_admin: [{ minute: '2026-12-31T05:00:00.000Z', session_id: visit.sessionId, user_id: 'u', page: '/dashboard/admin/health', requests: 2 }],
    });
  });
});

it('names a device', () => {
  expect(deviceName('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36')).toBe('Chrome on Mac');
  expect(deviceName('Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 Version/19.0 Mobile Safari/604.1')).toBe('Safari on iPhone');
  expect(deviceName(null)).toBe('Unknown device');
});
