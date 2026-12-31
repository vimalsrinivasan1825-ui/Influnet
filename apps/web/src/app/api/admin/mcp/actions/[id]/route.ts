/**
 * POST /api/admin/mcp/actions/[id] { approve } → { status, result }
 *
 * A person decides on something Claude asked for. Approving runs the console's
 * own route with THIS request's sign-in (lib/mcp/actions.ts). Claude's token
 * cannot reach this address: it is not a Supabase token.
 */
import { z } from 'zod';
import { adminJson, adminNoRoute, jsonError, withOwner } from '@/lib/api';
import { auditAdmin } from '@/lib/admin-audit';
import { ACTIONS } from '@/lib/mcp/actions';

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const auth = await withOwner(req);
    if (!auth.ok) return auth.res;
    const { supabase: sb, user } = auth;
    const { id } = await ctx.params;
    const body = z.strictObject({ approve: z.boolean() }).safeParse(await req.json().catch(() => null));
    if (!z.uuid().safeParse(id).success || !body.success) return jsonError(400, 'approve must be true or false');
    const { approve } = body.data;

    // One update that only matches a waiting row: two taps cannot run it twice.
    const { data: row, error } = await sb.from('mcp_action_requests')
      .update({ status: approve ? 'running' : 'declined', decided_at: new Date().toISOString() })
      .eq('id', id).eq('user_id', user.id).eq('status', 'pending').gt('expires_at', new Date().toISOString())
      .select('action, params').maybeSingle();
    if (error) return jsonError(500, 'Could not save your decision', error);
    if (!row) return jsonError(409, 'This request was already decided, or it expired.');

    const noted = await auditAdmin({
      actorId: user.id, actorEmail: user.email, action: approve ? 'mcp_action_approved' : 'mcp_action_declined',
      targetType: 'mcp_action', targetId: id, metadata: { action: row.action, params: row.params }, req,
    });
    if (!approve) return adminJson(req, { status: 'declined', result: null });

    const finish = async (status: 'done' | 'failed', result: string) => {
      const { error: saveError } = await sb.from('mcp_action_requests').update({ status, result }).eq('id', id);
      if (saveError) console.error('[mcp] could not record the outcome', saveError.message);
      return adminJson(req, { status, result });
    };
    if (!noted) return finish('failed', 'The audit log could not be written, so nothing was changed.');

    const act = ACTIONS[row.action];
    const params = act?.params.safeParse(row.params);
    if (!act || !params?.success) return finish('failed', 'This request is no longer supported.');
    try {
      const about = await act.describe(sb, params.data);
      if (about.blocked) return finish('failed', about.blocked);
      const res = await act.run(req, params.data);
      if (res.ok) return finish('done', about.title);
      const why = await res.json().catch(() => null);
      return finish('failed', why?.error ?? 'Influnet refused this change.');
    } catch (err) {
      console.error('[mcp] approved action threw', err);
      return finish('failed', 'Something went wrong. Check the page itself before trying again.');
    }
  } catch (error) {
    return jsonError(500, 'Could not save your decision', error);
  }
}

// Every method answers, as at an address that does not exist (lib/admin-owner.ts).
export { adminNoRoute as GET, adminNoRoute as PUT, adminNoRoute as PATCH, adminNoRoute as DELETE };
