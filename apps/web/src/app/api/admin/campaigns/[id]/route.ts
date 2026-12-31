/**
 * PATCH /api/admin/campaigns/[id] → { campaign }
 *
 * Envelope: `campaign`.
 *
 * Admin-only: approve (pending_review → live), reject, or remove a campaign.
 */
import { z } from 'zod';
import { adminJson, jsonError, withAdmin } from '@/lib/api';
import { auditAdmin } from '@/lib/admin-audit';

const PatchSchema = z.object({
  action: z.enum(['approve', 'reject', 'remove']),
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
    };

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
      metadata: { action, status: statusMap[action], reason: reason ?? null },
      req,
    });

    return adminJson(req, { campaign });
  } catch (error: any) {
    return jsonError(500, 'Internal server error', error);
  }
}
