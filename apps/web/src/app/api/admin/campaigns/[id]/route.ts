/**
 * PATCH /api/admin/campaigns/[id] → { campaign }
 *
 * Envelope: `campaign`.
 *
 * Admin-only: approve (pending_review → live), reject, remove, close (no more
 * applications), or bring a removed or closed one back. There is no "paused"
 * status; closing is the nearest thing.
 */
import { z } from 'zod';
import { adminJson, jsonError, withAdmin } from '@/lib/api';
import { auditAdmin } from '@/lib/admin-audit';

const PatchSchema = z.object({
  action: z.enum(['approve', 'reject', 'remove', 'close', 'restore']),
  reason: z.string().max(500).optional(),
});

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    // withAdmin is the gate. The table has no admin policy, so saving as the
    // caller changed nothing and answered 404. The "business must be approved"
    // trigger applies to the service role too.
    const auth = await withAdmin(req);
    if (!auth.ok) return auth.res;
    const { supabase } = auth;
    const { id } = await context.params;

    const parsed = PatchSchema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) {
      return adminJson(req,
        { error: 'Validation failed', details: parsed.error.format() },
        { status: 400 },
      );
    }
    const { action, reason } = parsed.data;

    const statusMap: Record<string, string> = {
      approve: 'live',
      reject: 'draft',
      remove: 'removed',
      close: 'closed',
      restore: 'live',
    };

    const { data: was } = await supabase
      .from('campaigns')
      .select('status, expires_at, published_at')
      .eq('id', id)
      .maybeSingle();
    if (!was) return jsonError(404, 'Campaign not found');
    if (action === 'restore') {
      if (was.status !== 'removed' && was.status !== 'closed') {
        return jsonError(409, 'Only a removed or closed campaign can be brought back.');
      }
      // One that never went live goes back to its draft, not straight to creators.
      if (!was.published_at) statusMap.restore = 'draft';
      else if (was.expires_at && Date.parse(was.expires_at) <= Date.now()) {
        return jsonError(409, 'Its closing date has passed, so it cannot go live again.');
      }
    }

    const updates: Record<string, unknown> = {
      status: statusMap[action],
      updated_at: new Date().toISOString(),
    };

    if (action === 'approve') {
      updates.published_at = new Date().toISOString();
    }
    if (action === 'remove' && reason) {
      updates.removed_reason = reason;
    }
    if (action === 'restore') {
      updates.removed_reason = null;
    }

    const { data: campaign, error } = await supabase
      .from('campaigns')
      .update(updates)
      .eq('id', id)
      .select()
      .single();

    if (error?.message?.includes('business_not_approved')) {
      return jsonError(409, 'Approve the business first. Its campaign cannot go live before that.');
    }
    if (error && error.code !== 'PGRST116') return jsonError(500, 'Could not update this campaign', error);
    if (!campaign) return jsonError(404, 'Campaign not found');

    await auditAdmin({
      actorId: auth.user.id,
      actorEmail: auth.user.email ?? null,
      action: 'campaign_moderated',
      targetId: id,
      targetType: 'campaign',
      metadata: { action, before: was.status, after: statusMap[action], reason: reason ?? null },
      req,
    });

    return adminJson(req, { campaign });
  } catch (error: any) {
    return jsonError(500, 'Internal server error', error);
  }
}
