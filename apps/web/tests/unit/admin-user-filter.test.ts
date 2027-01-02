import { describe, expect, it } from 'vitest';
import { NO_FILTERS, USERS_PAGE_SIZE, laterOf, readUsersQuery, statusOf, usersPath } from '@/lib/admin-user-filter';

// What each filter finds is decided in the database: supabase/tests/admin_users_page_test.sql.
const back = (path: string) => readUsersQuery(new URL(path, 'http://x').searchParams);

describe('admin user filters', () => {
  it('reads approval for a business and verification for a creator', () => {
    expect(statusOf({ role: 'influencer', verification_status: 'in_review' })).toBe('waiting');
    expect(statusOf({ role: 'business_owner', approval_status: 'approved', verification_status: 'unverified' })).toBe('verified');
    expect(statusOf({ role: 'influencer', verification_status: 'unverified' })).toBe('none');
  });

  it('sends only what is set, and the route reads the same back', () => {
    expect(usersPath('real', NO_FILTERS, 1)).toBe('/api/admin/users?kind=real');
    const f = { search: 'a&b +91', role: 'influencer', status: 'waiting', joined: '7', seen: 'away30', state: 'Tamil Nadu' } as const;
    expect(back(usersPath('test', f, 3))).toEqual({ ...f, kind: 'test', page: 3, pageSize: USERS_PAGE_SIZE });
  });

  it('treats anything unknown as not set', () => {
    expect(back('/?kind=x&role=root&status=1&joined=9&seen=z&page=-4')).toEqual({ ...NO_FILTERS, kind: 'real', page: 1, pageSize: USERS_PAGE_SIZE });
  });

  it('takes the later of last use and last sign-in', () => {
    expect(laterOf('2026-12-26T05:00:00+00:00', '2026-12-26T06:00:00.123Z')).toBe('2026-12-26T06:00:00.123Z');
    expect([laterOf(null, 'x'), laterOf('x', undefined), laterOf(null, null)]).toEqual(['x', 'x', null]);
  });
});
