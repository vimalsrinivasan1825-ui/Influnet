import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * withAdmin is the server-side gate for every /api/admin route. The catalog
 * (admin-access.test.ts) decides which section a path belongs to; this proves
 * the gate actually refuses on that decision — and fails CLOSED for a member
 * row that is missing or disabled, while a missing TABLE (migration 176 not
 * applied) keeps the pre-team behaviour instead of locking every admin out.
 */

const state: {
  role: string;
  isSuper: boolean;
  member: Record<string, unknown> | null;
  memberError: { code?: string; message?: string } | null;
  owner: { id: string; email: string } | null;
  ownerError: { code?: string; message?: string } | null;
  factor: boolean;
  door: { mac: boolean; open: boolean } | null;
} = { role: 'admin', isSuper: false, member: null, memberError: null, owner: null, ownerError: null, factor: false, door: { mac: false, open: false } };

const checks = { n: 0 };

function builder(table: string, cols: string) {
  const result = () => {
    if (table === 'profiles' && cols === 'role') return { data: { role: state.role }, error: null };
    if (table === 'profiles' && cols === 'is_super_admin') return { data: { is_super_admin: state.isSuper }, error: null };
    if (table === 'admin_members') return { data: state.memberError ? null : state.member, error: state.memberError };
    return { data: null, error: null };
  };
  const b: any = {
    eq: () => b,
    single: async () => result(),
    maybeSingle: async () => result(),
  };
  return b;
}

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    auth: { getUser: async () => (checks.n++, { data: { user: { id: 'u1', email: 'u1@test.com', factors: state.factor ? [{ status: 'verified' }] : [] } }, error: null }) },
    from: (table: string) => ({ select: (cols: string) => builder(table, cols) }),
    rpc: async (fn: string) => {
      if (fn === 'console_owner_identity') return { data: state.owner ? [state.owner] : [], error: state.ownerError };
      if (fn === 'is_console_owner') return { data: state.owner?.id === 'u1', error: null };
      if (fn === 'owner_door') return state.door ? { data: state.door, error: null } : { data: null, error: { code: '57014' } };
      return { data: null, error: null };
    },
  }),
}));
vi.mock('@/lib/logger', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
vi.mock('@/lib/observability', () => ({ captureException: vi.fn() }));

process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://x.supabase.co';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'service';

const { withAdmin, withOwner, withSuperAdmin, adminAccessFor, adminJson, adminRows, forgetConsoleOwner } = await import('@/lib/api');

const token = (aal: string) => `h.${Buffer.from(JSON.stringify({ aal, amr: aal === 'aal2' ? [{ method: 'totp', timestamp: 1 }] : [] })).toString('base64url')}.s`;
const req = (path: string, method = 'GET', bearer = 't') =>
  new Request(`https://app.test${path}`, { method, headers: { Authorization: `Bearer ${bearer}` } });

async function status(path: string, method = 'GET') {
  const r = await withAdmin(req(path, method));
  return r.ok ? 200 : r.res.status;
}

beforeEach(() => {
  state.role = 'admin';
  state.isSuper = false;
  state.member = null;
  state.memberError = null;
  state.owner = null;
  state.ownerError = null;
  state.factor = false;
  state.door = { mac: false, open: false };
  forgetConsoleOwner();
});

describe('withAdmin — section gate', () => {
  it('a super admin passes every section', async () => {
    state.isSuper = true;
    expect(await status('/api/admin/payments')).toBe(404); // no section of that name
    expect(await status('/api/admin/users/1', 'DELETE')).toBe(200);
  });

  it('staff reach only their sections, at their level', async () => {
    state.member = { tier: 'staff', permissions: { users: 'view', leads: 'manage' }, hidden_fields: [], disabled_at: null };
    expect(await status('/api/admin/users')).toBe(200);
    expect(await status('/api/admin/users/1', 'PATCH')).toBe(403);
    expect(await status('/api/admin/leads/1', 'PATCH')).toBe(200);
    expect(await status('/api/admin/insights/payments')).toBe(403);
    expect(await status('/api/admin/insights/leads')).toBe(200);
    expect(await status('/api/admin/health')).toBe(404);
    expect(await status('/api/admin/tier')).toBe(200);
  });

  it('says why: view-only vs no access', async () => {
    state.member = { tier: 'staff', permissions: { users: 'view' }, hidden_fields: [], disabled_at: null };
    const viewOnly = await withAdmin(req('/api/admin/users/1', 'DELETE'));
    const none = await withAdmin(req('/api/admin/support'));
    expect(!viewOnly.ok && (await viewOnly.res.json()).error).toBe('You have view-only access to Users.');
    expect(!none.ok && (await none.res.json()).error).toBe('Your account does not have access to Support.');
  });

  it('an unmapped route does not exist for the team', async () => {
    state.member = { tier: 'admin', permissions: { users: 'manage' }, hidden_fields: [], disabled_at: null };
    expect(await status('/api/admin/something-new')).toBe(404);
  });

  it('a disabled member is refused', async () => {
    state.member = { tier: 'admin', permissions: { users: 'manage' }, hidden_fields: [], disabled_at: '2026-09-28T00:00:00Z' };
    expect(await status('/api/admin/users')).toBe(403);
  });

  it('an admin with no member row fails closed', async () => {
    expect(await status('/api/admin/users')).toBe(403);
  });

  it('a missing admin_members table keeps pre-176 behaviour (all but developer)', async () => {
    state.memberError = { code: 'PGRST205', message: "Could not find the table 'public.admin_members' in the schema cache" };
    expect(await status('/api/admin/users/1', 'DELETE')).toBe(200);
    expect(await status('/api/admin/health')).toBe(404);
  });

  it('any other read error is a 503, not access', async () => {
    state.memberError = { code: '57014', message: 'canceling statement due to statement timeout' };
    expect(await status('/api/admin/users')).toBe(503);
  });

  it('a non-admin never reaches the section check', async () => {
    state.role = 'influencer';
    state.isSuper = true;
    expect(await status('/api/admin/users')).toBe(403);
  });

  it('records the access on the request for field hiding', async () => {
    state.member = { tier: 'staff', permissions: { users: 'view' }, hidden_fields: ['email'], disabled_at: null };
    const r = req('/api/admin/users');
    await withAdmin(r);
    expect(adminAccessFor(r)?.hiddenFields).toEqual(['email']);
  });
});

describe('the owner (migration 272)', () => {
  const OWNED = ['health', 'health/jobs', 'vendors', 'observability', 'rate-limits', 'emails', 'issues', 'errors', 'mcp', 'control', 'mac'];

  it('another super admin gets the answer of an address that does not exist', async () => {
    state.isSuper = true;
    state.owner = { id: 'own-1', email: 'own@test.com' };
    const missing = await withAdmin(req('/api/admin/zzz'));
    const expected = !missing.ok && [missing.res.status, await missing.res.text()];
    expect(expected).toEqual([404, '{"error":"Not found"}']);
    for (const p of [...OWNED, 'users/own-1', 'team/OWN-1', 'users/%6fwn-1', 'audit?actorId=own-1']) {
      for (const m of ['GET', 'POST']) {
        const r = await withAdmin(req(`/api/admin/${p}`, m));
        expect(!r.ok && [r.res.status, await r.res.text()], `${m} ${p}`).toEqual(expected);
      }
    }
    const asOwner = await withOwner(req('/api/admin/users'));
    expect(!asOwner.ok && asOwner.res.status).toBe(404);
  });

  it('and never receives the owner in an answer', async () => {
    state.isSuper = true;
    state.owner = { id: 'own-1', email: 'own@test.com' };
    const r = req('/api/admin/users');
    await withAdmin(r);
    const text = await adminJson(r, { users: [{ id: 'own-1' }, { id: 'u2', by: 'own-1', mail: 'OWN@test.com' }] }).text();
    expect(text).toBe('{"users":[{"id":"u2","by":null,"mail":null}]}');
    expect(adminRows(r, [{ id: 'own-1' }, { id: 'u2' }])).toEqual([{ id: 'u2' }]);
  });

  it('opens everything, once this sign-in was opened with the Mac', async () => {
    state.isSuper = true;
    state.owner = { id: 'u1', email: 'u1@test.com' };
    const code = async (bearer: string) => {
      const r = await withAdmin(req('/api/admin/users', 'GET', bearer));
      return r.ok ? 'ok' : (await r.res.json()).code;
    };
    expect(await code(token('aal1'))).toBe('mfa_enroll_required');
    state.factor = true;
    expect(await code(token('aal1'))).toBe('mfa_required');
    // The code alone leads only to registering the Mac.
    expect(await code(token('aal2'))).toBe('fingerprint_setup_required');
    // With a Mac registered, password and code on another computer are not enough.
    state.door = { mac: true, open: false };
    expect(await code(token('aal2'))).toBe('fingerprint_required');
    const shut = await withOwner(req('/api/admin/control', 'GET', token('aal2')));
    expect(!shut.ok && shut.res.status).toBe(403);
    state.door = null;
    expect((await withAdmin(req('/api/admin/users', 'GET', token('aal2')))).ok, 'a door that cannot be read is shut').toBe(false);
    state.door = { mac: true, open: true };
    expect(await code(token('aal1'))).toBe('ok');
    for (const p of OWNED) {
      const r = await withOwner(req(`/api/admin/${p}`, 'GET', token('aal2')));
      expect(r.ok, p).toBe(true);
    }
    const r = req('/api/admin/users', 'GET', token('aal2'));
    await withAdmin(r);
    expect(await adminJson(r, { id: 'u1' }).json()).toEqual({ id: 'u1' });
  });

  it('refuses the request when it cannot tell who to hide, but works before 272', async () => {
    state.isSuper = true;
    state.ownerError = { code: '57014' };
    expect(await status('/api/admin/users')).toBe(503);
    state.ownerError = { code: 'PGRST202' };
    expect(await status('/api/admin/users')).toBe(200);
  });
});

describe('withSuperAdmin', () => {
  it('refuses a full admin, admits a super admin', async () => {
    state.member = { tier: 'admin', permissions: { users: 'manage' }, hidden_fields: [], disabled_at: null };
    const r1 = await withSuperAdmin(req('/api/admin/tier'));
    expect(r1.ok).toBe(false);
    state.isSuper = true;
    const r2 = await withSuperAdmin(req('/api/admin/tier'));
    expect(r2.ok).toBe(true);
  });
});

describe('adminJson — hidden fields never leave the server', () => {
  const body = { users: [{ id: '1', name: 'Asha', email: 'a@x.com', phone: '+91999', city: 'Chennai' }] };

  it('masks the caller\'s hidden groups in JSON and CSV rows', async () => {
    state.member = { tier: 'staff', permissions: { users: 'view' }, hidden_fields: ['email', 'phone'], disabled_at: null };
    const r = req('/api/admin/users');
    await withAdmin(r);
    const out = await adminJson(r, body).json();
    expect(out.users[0]).toEqual({ id: '1', name: 'Asha', email: 'Hidden', phone: 'Hidden', city: 'Chennai' });
    expect(adminRows(r, body.users)[0].email).toBe('Hidden');
  });

  it('passes everything through for a super admin', async () => {
    state.isSuper = true;
    const r = req('/api/admin/users');
    await withAdmin(r);
    expect(await adminJson(r, body).json()).toEqual(body);
  });

  it('keeps the status and headers it was given', async () => {
    state.isSuper = true;
    const r = req('/api/admin/users');
    await withAdmin(r);
    const res = adminJson(r, { error: 'x' }, { status: 409, headers: { 'Cache-Control': 'no-store' } });
    expect(res.status).toBe(409);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
  });
});

describe('several reads at the same moment', () => {
  it('share one sign-in check, and the next read checks again', async () => {
    state.isSuper = true;
    checks.n = 0;
    const all = await Promise.all([1, 2, 3, 4].map(() => status('/api/admin/users')));
    expect([all, checks.n]).toEqual([[200, 200, 200, 200], 1]);
    await status('/api/admin/users');
    expect(checks.n).toBe(2);
  });

  it('never share for a write, and a member switched off is refused on the next read', async () => {
    state.member = { tier: 'staff', permissions: { users: 'manage' }, hidden_fields: [], disabled_at: null };
    checks.n = 0;
    await Promise.all([1, 2].map(() => status('/api/admin/users/1', 'PATCH')));
    expect(checks.n).toBe(2);
    expect(await status('/api/admin/users')).toBe(200);
    state.member = { ...state.member, disabled_at: '2027-01-02T00:00:00Z' };
    expect(await status('/api/admin/users')).toBe(403);
  });
});
