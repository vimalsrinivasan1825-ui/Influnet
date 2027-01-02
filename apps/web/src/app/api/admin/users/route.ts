import { adminJson, hiddenAdminFor, jsonError, withAdmin } from '@/lib/api';
import { cached } from '@/lib/admin-cache';
import { readUsersQuery } from '@/lib/admin-user-filter';

/**
 * GET /api/admin/users?kind=&role=&status=&joined=&seen=&state=&search=&page=
 *
 * One page of people, the totals for every tab, and the signups that stalled
 * (a login with no profile). All of it is counted in the database by
 * admin_users_page (migration 304), which reads `auth.users` itself.
 */
export async function GET(req: Request) {
  try {
    const auth = await withAdmin(req);
    if (!auth.ok) return auth.res;

    const q = readUsersQuery(new URL(req.url).searchParams);
    const args = {
      p_kind: q.kind,
      p_role: q.role,
      p_status: q.status,
      p_joined: q.joined,
      p_seen: q.seen,
      p_state: q.state,
      p_search: q.search,
      // Nobody may find a person by a field that is hidden from them.
      p_hidden: auth.access.hiddenFields,
      p_hide_user: hiddenAdminFor(req)?.id ?? null,
      p_limit: q.pageSize,
      p_offset: (q.page - 1) * q.pageSize,
    };
    const read = async () => {
      const { data, error } = await auth.supabase.rpc('admin_users_page', args);
      if (error) throw error;
      return data;
    };
    // Searches are all different, so keeping them would only fill the memory.
    const data = await (q.search ? read() : cached(`users:${JSON.stringify(args)}`, read));
    return adminJson(req, { ...data, page: q.page, page_size: q.pageSize });
  } catch (error) {
    return jsonError(500, 'Could not load users', error);
  }
}
