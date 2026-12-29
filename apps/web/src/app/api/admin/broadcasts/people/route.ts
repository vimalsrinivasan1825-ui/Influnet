import { adminJson, jsonError, withAdmin } from '@/lib/api';

/**
 * GET /api/admin/broadcasts/people?q= → { people }
 * GET /api/admin/broadcasts/people?id= → { people }  that one person, for using a broadcast again
 *
 * Finds one person to send a broadcast to, by name, username, company or email.
 * It sits under broadcasts, so staff who may send do not also need the Users
 * section. Admin accounts are left out: a broadcast never reaches them.
 */
const LIMIT = 8;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(req: Request) {
  try {
    const auth = await withAdmin(req);
    if (!auth.ok) return auth.res;
    const { supabase, access } = auth;

    const params = new URL(req.url).searchParams;
    const one = params.get('id');
    if (one) {
      if (!UUID_RE.test(one)) return jsonError(400, 'Invalid person id');
      return await describe(req, supabase, [one]);
    }

    const q = (params.get('q') ?? '').trim().replace(/^@/, '').slice(0, 80);
    if (q.length < 2) return adminJson(req, { people: [] });
    const like = `%${q.replace(/[\\%_]/g, '\\$&')}%`;

    const roles = ['influencer', 'business_owner'];
    const [names, emails, creators, companies, handles] = await Promise.all([
      supabase.from('profiles').select('id').in('role', roles).ilike('name', like).limit(LIMIT),
      // Someone who may not see email addresses must not be able to guess them here.
      access.hiddenFields.includes('email')
        ? { data: [], error: null }
        : supabase.from('profiles').select('id').in('role', roles).ilike('email', like).limit(LIMIT),
      supabase.from('influencer_profiles').select('user_id').ilike('username', like).limit(LIMIT),
      supabase.from('business_profiles').select('user_id').ilike('company_name', like).limit(LIMIT),
      supabase.from('business_profiles').select('user_id').ilike('username', like).limit(LIMIT),
    ]);
    const failed = [names, emails, creators, companies, handles].find((r) => r.error);
    if (failed) return jsonError(500, 'Could not search people', failed.error);

    // Username matches first: they are the most exact.
    const ids = [...new Set([...rows(creators), ...rows(handles), ...rows(names), ...rows(companies), ...rows(emails)])].slice(0, 20);
    return await describe(req, supabase, ids);
  } catch (error) {
    return jsonError(500, 'Could not search people', error);
  }
}

type Admin = Extract<Awaited<ReturnType<typeof withAdmin>>, { ok: true }>['supabase'];

/** What the form shows about each person, in the order given. */
async function describe(req: Request, supabase: Admin, ids: string[]) {
  if (!ids.length) return adminJson(req, { people: [] });
  const roles = ['influencer', 'business_owner'];
  const [profiles, inf, biz, devices] = await Promise.all([
    supabase.from('profiles').select('id, name, email, role, is_test_user').in('id', ids).in('role', roles),
    supabase.from('influencer_profiles').select('user_id, username').in('user_id', ids),
    supabase.from('business_profiles').select('user_id, username, company_name').in('user_id', ids),
    supabase.from('push_devices').select('user_id').in('user_id', ids).is('disabled_at', null).eq('permission', 'granted'),
  ]);
  if (profiles.error) return jsonError(500, 'Could not search people', profiles.error);

  const by = (r: { data: any }) => new Map<string, any>((r.data ?? []).map((x: any) => [x.user_id, x]));
  const infBy = by(inf), bizBy = by(biz), deviceBy = by(devices);
  const people = ((profiles.data ?? []) as any[])
    .sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id))
    .slice(0, LIMIT)
    .map((p) => ({
      id: p.id,
      name: bizBy.get(p.id)?.company_name || p.name || 'No name',
      username: infBy.get(p.id)?.username ?? bizBy.get(p.id)?.username ?? null,
      email: p.email,
      role: p.role,
      is_test: !!p.is_test_user,
      gets_push: deviceBy.has(p.id),
    }));
  return adminJson(req, { people });
}

const rows = (r: { data: any }): string[] => (r.data ?? []).map((x: any) => x.id ?? x.user_id);
