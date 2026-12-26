import { describe, expect, it } from 'vitest';
import { NO_FILTERS, laterOf, matchesFilters, stateOf, statusOf, type FilterableUser, type UserFilters } from '@/lib/admin-user-filter';

// 26 Dec 2026, 12:30 in India.
const NOW = Date.parse('2026-12-26T07:00:00Z');
const creator: FilterableUser = {
  role: 'influencer', name: 'Asha Rao', email: 'asha@example.com', phone: '+919800000000', username: 'asharao',
  location: 'New Delhi, Delhi', created_at: '2026-12-25T18:45:00Z', last_seen_at: '2026-12-19T07:00:00Z', verification_status: 'in_review',
};
const business: FilterableUser = {
  role: 'business_owner', name: 'Ravi', email: 'r@example.com', company_name: 'Tea House', location: 'West Bengal',
  created_at: '2026-12-20T07:00:00Z', last_seen_at: null, approval_status: 'approved', verification_status: 'unverified',
};
const hit = (u: FilterableUser, f: Partial<UserFilters>) => matchesFilters(u, { ...NO_FILTERS, ...f }, NOW);

describe('admin user filters', () => {
  it('separates creators from businesses', () => {
    expect([hit(creator, { role: 'influencer' }), hit(business, { role: 'influencer' })]).toEqual([true, false]);
    expect([hit(creator, { role: 'business_owner' }), hit(business, { role: 'business_owner' })]).toEqual([false, true]);
  });

  it('reads approval for a business and verification for a creator', () => {
    expect([statusOf(creator), statusOf(business)]).toEqual(['waiting', 'verified']);
    expect(statusOf({ ...creator, verification_status: 'unverified' })).toBe('none');
    expect(hit({ ...creator, role: 'admin' }, { status: 'none' })).toBe(false);
  });

  it('counts India days, so 00:15 on the 26th is today', () => {
    expect(hit(creator, { joined: 'today' })).toBe(true);
    expect(hit({ ...creator, created_at: '2026-12-25T18:15:00Z' }, { joined: 'today' })).toBe(false);
    expect([hit(business, { joined: '7' }), hit({ ...business, created_at: '2026-12-19T07:00:00Z' }, { joined: '7' })]).toEqual([true, false]);
  });

  it('finds people who went quiet, and those never seen', () => {
    expect([hit(creator, { seen: '7' }), hit(creator, { seen: 'away7' }), hit(creator, { seen: 'away30' })]).toEqual([false, true, false]);
    expect([hit(business, { seen: 'never' }), hit(business, { seen: 'away7' }), hit(creator, { seen: 'never' })]).toEqual([true, false, false]);
  });

  it('filters by state and searches every name a person has', () => {
    expect([stateOf('New Delhi, Delhi'), stateOf('West Bengal'), stateOf(''), stateOf(null)]).toEqual(['Delhi', 'West Bengal', null, null]);
    expect([hit(creator, { state: 'Delhi' }), hit(business, { state: 'Delhi' })]).toEqual([true, false]);
    for (const search of ['@AshaRao', 'rao', '98000', 'asha@ex']) expect(hit(creator, { search }), search).toBe(true);
    expect(hit(business, { search: 'tea house' })).toBe(true);
  });

  it('takes the later of last use and last sign-in', () => {
    expect(laterOf('2026-12-26T05:00:00+00:00', '2026-12-26T06:00:00.123Z')).toBe('2026-12-26T06:00:00.123Z');
    expect([laterOf(null, 'x'), laterOf('x', undefined), laterOf(null, null)]).toEqual(['x', 'x', null]);
  });
});
