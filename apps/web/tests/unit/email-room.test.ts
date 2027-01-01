import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { emailRoom } from '@/lib/email/policy';
import { noEmailRoom } from '@/lib/business-check';

/** Stands in for the two reads: the limits, and how many went out. */
function db(limit: number, went: number | null) {
  const count = { in: () => count, gte: async () => (went === null ? { count: null, error: { message: 'down' } } : { count: went, error: null }) };
  return {
    from: (table: string) => ({
      select: () => (table === 'email_settings'
        ? { maybeSingle: async () => ({ data: { fallback_delay_minutes: 1, user_daily_cap: 3, user_monthly_cap: 30, global_daily_cap: limit }, error: null }) }
        : count),
    }),
  } as unknown as SupabaseClient;
}

describe('room for emails before asking businesses', () => {
  it('says how many can still go out', async () => {
    expect(await emailRoom(db(300, 210))).toEqual({ left: 90, used: 210, limit: 300 });
  });
  it('is never below zero', async () => {
    expect((await emailRoom(db(80, 210)))?.left).toBe(0);
  });
  it('is unknown, not zero, when it cannot be read', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await emailRoom(db(80, null))).toBeNull();
  });
  it('tells the team the numbers', () => {
    expect(noEmailRoom({ left: 0, used: 210, limit: 80 })).toContain('210 emails went out in the last 24 hours and the limit is 80');
  });
});
