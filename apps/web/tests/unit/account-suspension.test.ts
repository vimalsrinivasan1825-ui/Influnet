import { beforeEach, describe, expect, it, vi } from 'vitest';

const rows: { user_id: string | null; email: string | null; ends_at: string | null }[] = [];
let fail = false;
vi.mock('@/lib/supabase/service', () => ({
  serviceRoleClient: () => ({
    from: () => ({
      select: () => ({
        is: async () => (fail ? { data: null, error: { message: 'down' } } : { data: [...rows], error: null }),
      }),
    }),
  }),
}));

import { refuseSuspended } from '@/lib/api';
import { bustSuspensions, isSuspendedEmail, suspensionFor } from '@/lib/suspension';

const ahead = new Date(Date.now() + 86_400_000).toISOString();
const past = new Date(Date.now() - 86_400_000).toISOString();
const request = (method: string, path: string) => new Request(`http://localhost${path}`, { method });

beforeEach(() => {
  rows.length = 0;
  fail = false;
  bustSuspensions();
});

describe('a suspended account', () => {
  it('gets 403 with a code, never 401, which an app answers by signing out', async () => {
    rows.push({ user_id: 'u1', email: 'a@x.test', ends_at: null });
    const res = await refuseSuspended(request('GET', '/api/home'), 'u1');
    expect(res?.status).toBe(403);
    expect(await res?.json()).toMatchObject({ code: 'account_suspended' });
    expect(await refuseSuspended(request('GET', '/api/home'), 'u2')).toBeNull();
  });

  it('can still load and delete its own profile', async () => {
    rows.push({ user_id: 'u1', email: null, ends_at: null });
    expect(await refuseSuspended(request('GET', '/api/profile'), 'u1')).toBeNull();
    expect(await refuseSuspended(request('DELETE', '/api/profile'), 'u1')).toBeNull();
    expect(await refuseSuspended(request('PATCH', '/api/profile'), 'u1')).not.toBeNull();
  });

  it('is let back by the end date alone', async () => {
    rows.push({ user_id: 'u1', email: 'a@x.test', ends_at: past }, { user_id: 'u2', email: 'b@x.test', ends_at: ahead });
    expect(await suspensionFor('u1')).toBeNull();
    expect(await suspensionFor('u2')).toEqual({ endsAt: ahead });
    expect(await isSuspendedEmail('A@x.test')).toBe(false);
    expect(await isSuspendedEmail(' B@X.test ')).toBe(true);
  });

  it('stays known when the list cannot be read again', async () => {
    rows.push({ user_id: 'u1', email: null, ends_at: null });
    expect(await suspensionFor('u1')).not.toBeNull();
    fail = true;
    vi.useFakeTimers({ now: Date.now() + 60_000 });
    expect(await suspensionFor('u1')).not.toBeNull();
    vi.useRealTimers();
  });
});
