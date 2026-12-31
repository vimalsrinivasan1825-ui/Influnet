/**
 * DELETE /api/admin/control/sessions { session_ids } → { ended }
 *
 * Signs admins out. The sign-in itself is deleted, so its next request is refused
 * by the auth server, by withAdmin and by is_admin() in the database (266). The
 * owner's own current sign-in is left alone: that is what Sign out is for.
 */
import { z } from 'zod';
import { adminJson, adminNoRoute, jsonError, sessionIdOf, withOwner } from '@/lib/api';
import { auditAdmin } from '@/lib/admin-audit';

export async function DELETE(req: Request) {
  try {
    const auth = await withOwner(req);
    if (!auth.ok) return auth.res;
    const parsed = z.strictObject({ session_ids: z.array(z.uuid()).min(1).max(5000) }).safeParse(await req.json().catch(() => null));
    if (!parsed.success) return jsonError(400, 'session_ids is required');
    const ids = parsed.data.session_ids.filter((id) => id !== sessionIdOf(req));
    if (ids.length === 0) return jsonError(400, 'This is the sign-in you are using now. Use Sign out instead.');
    const { data, error } = await auth.supabase.rpc('owner_end_admin_sessions', { p_sessions: ids });
    if (error) return jsonError(500, 'Could not sign them out', error);
    await auditAdmin({
      actorId: auth.user.id, actorEmail: auth.user.email, action: 'admin_sessions_ended', targetType: 'admin_session',
      metadata: { sessions: ids, ended: data }, req,
    });
    return adminJson(req, { ended: data });
  } catch (error) {
    return jsonError(500, 'Could not sign them out', error);
  }
}

// Every method answers, as at an address that does not exist (lib/admin-owner.ts).
export { adminNoRoute as GET, adminNoRoute as POST, adminNoRoute as PUT, adminNoRoute as PATCH };
