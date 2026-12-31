/**
 * Claude's connection to Influnet, console side. Super admins only.
 *
 * GET                     → { enabled, address, connections, requests }
 *                           `requests` carry the live facts of anything waiting.
 * PATCH  { enabled }      → { enabled }. Turning it on needs a sign-in with the
 *                           authenticator app; turning it off never does.
 * DELETE { connection_id} → { ok }: ends one connection at once.
 */
import { z } from 'zod';
import { adminJson, jsonError, secondFactorAt, withSuperAdmin } from '@/lib/api';
import { auditAdmin } from '@/lib/admin-audit';
import { ACTIONS } from '@/lib/mcp/actions';
import { resourceUrl } from '@/lib/mcp/oauth';

export async function GET(req: Request) {
  try {
    const auth = await withSuperAdmin(req);
    if (!auth.ok) return auth.res;
    const { supabase: sb, user } = auth;
    const [settings, connections, requests] = await Promise.all([
      sb.from('mcp_settings').select('enabled').single(),
      sb.from('mcp_connections').select('id, app, created_at, last_used_at, expires_at, ended_at, ended_reason, person:profiles!mcp_connections_user_id_fkey(id, name)')
        .order('created_at', { ascending: false }).limit(20),
      sb.from('mcp_action_requests').select('id, action, params, reason, status, result, created_at, expires_at, decided_at')
        .eq('user_id', user.id).order('created_at', { ascending: false }).limit(50),
    ]);
    const error = settings.error ?? connections.error ?? requests.error;
    if (error) return jsonError(503, 'This page needs database migration 265, or the database did not answer.', error);

    const rows = await Promise.all((requests.data as any[]).map(async (r) => {
      const expired = r.status === 'pending' && new Date(r.expires_at) < new Date();
      const about = r.status === 'pending' && !expired ? await ACTIONS[r.action]?.describe(sb, r.params) : null;
      return { id: r.id, action: r.action, reason: r.reason, status: expired ? 'expired' : r.status, result: r.result, created_at: r.created_at, decided_at: r.decided_at, about: about ?? null };
    }));
    return adminJson(req, { enabled: settings.data.enabled, address: resourceUrl(), connections: connections.data, requests: rows });
  } catch (error) {
    return jsonError(500, 'Could not load this page', error);
  }
}

export async function PATCH(req: Request) {
  try {
    const auth = await withSuperAdmin(req);
    if (!auth.ok) return auth.res;
    const parsed = z.strictObject({ enabled: z.boolean() }).safeParse(await req.json().catch(() => null));
    if (!parsed.success) return jsonError(400, 'enabled must be true or false');
    const { enabled } = parsed.data;
    if (enabled && !secondFactorAt(req)) return jsonError(403, 'Set up two-factor sign-in and sign in with it first.');
    const { error } = await auth.supabase.from('mcp_settings').update({ enabled, updated_by: auth.user.id, updated_at: new Date().toISOString() }).eq('id', true);
    if (error) return jsonError(500, 'Could not save this', error);
    await auditAdmin({ actorId: auth.user.id, actorEmail: auth.user.email, action: 'mcp_switched', targetType: 'mcp', metadata: { enabled }, req });
    return adminJson(req, { enabled });
  } catch (error) {
    return jsonError(500, 'Could not save this', error);
  }
}

export async function DELETE(req: Request) {
  try {
    const auth = await withSuperAdmin(req);
    if (!auth.ok) return auth.res;
    const parsed = z.strictObject({ connection_id: z.uuid() }).safeParse(await req.json().catch(() => null));
    if (!parsed.success) return jsonError(400, 'connection_id is required');
    const { error } = await auth.supabase.from('mcp_connections').update({ ended_at: new Date().toISOString(), ended_reason: 'removed' })
      .eq('id', parsed.data.connection_id).is('ended_at', null);
    if (error) return jsonError(500, 'Could not end this connection', error);
    await auditAdmin({ actorId: auth.user.id, actorEmail: auth.user.email, action: 'mcp_connection_ended', targetType: 'mcp', targetId: parsed.data.connection_id, req });
    return adminJson(req, { ok: true });
  } catch (error) {
    return jsonError(500, 'Could not end this connection', error);
  }
}
