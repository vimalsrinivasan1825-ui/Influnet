import { z } from 'zod';
import { adminJson, jsonError, withAdmin } from '@/lib/api';
import { auditAdmin } from '@/lib/admin-audit';

/**
 * Admin project detail — participants, stage, budget, checklist, activity,
 * and the payment ledger. Read-only: no participant actions (no messaging,
 * no stage advancement) — this is oversight, not a way to operate the deal.
 */
export async function GET(req: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const auth = await withAdmin(req);
    if (!auth.ok) return auth.res;
    const { supabase } = auth;
    const { id } = await context.params;

    const { data: project, error: projectErr } = await supabase
      .from('campaign_projects')
      .select(`
        *,
        owner:profiles!campaign_projects_owner_user_id_fkey(id, name, email, role),
        counterparty:profiles!campaign_projects_counterparty_user_id_fkey(id, name, email, role)
      `)
      .eq('id', id)
      .single();

    if (projectErr || !project) {
      return jsonError(404, 'Project not found');
    }

    const [{ data: stageItems }, { data: activity }, { data: payments }] = await Promise.all([
      supabase
        .from('project_stage_items')
        .select('id, stage_key, label, owner_role, is_required, is_gate, position, done_at, done_by')
        .eq('project_id', id)
        .order('position', { ascending: true }),
      supabase
        .from('project_activity')
        .select('id, actor_user_id, type, summary, metadata, created_at')
        .eq('project_id', id)
        .order('created_at', { ascending: false }),
      supabase
        .from('project_payments')
        .select('id, stage_key, amount, currency, status, payer_id, created_at, paid_at')
        .eq('project_id', id)
        .order('created_at', { ascending: false }),
    ]);

    return adminJson(req, {
      project,
      stageItems: stageItems || [],
      activity: activity || [],
      // paise -> rupees for display.
      payments: (payments || []).map((p: any) => ({ ...p, amount: p.amount / 100 })),
    });
  } catch (error) {
    return jsonError(500, 'Could not load this project', error);
  }
}

const Change = z.object({ action: z.enum(['cancel', 'reopen']), reason: z.string().trim().min(3).max(500) });

/**
 * PATCH { action: 'cancel' | 'reopen', reason } → { project }
 *
 * Changes only whether the project is running. No payment, approval or sign-off
 * of either person is touched.
 */
export async function PATCH(req: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const auth = await withAdmin(req);
    if (!auth.ok) return auth.res;
    const { supabase, user } = auth;
    const { id } = await context.params;
    if (!/^\d+$/.test(id)) return jsonError(400, 'Not a valid project id');

    const parsed = Change.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return jsonError(400, 'Say what to do and give a reason of at least 3 letters.');
    const { action, reason } = parsed.data;

    const cancel = action === 'cancel';
    const now = new Date().toISOString();
    // The status is part of the filter, so a project that moved on meanwhile is
    // left alone.
    const { data: project, error } = await supabase
      .from('campaign_projects')
      .update(cancel
        ? { status: 'cancelled', cancelled_at: now, cancelled_by: null, cancellation_reason: 'Cancelled by Influnet', cancel_requested_by: null, updated_at: now }
        : { status: 'active', cancelled_at: null, cancelled_by: null, cancellation_reason: null, updated_at: now })
      .eq('id', id)
      .eq('status', cancel ? 'active' : 'cancelled')
      .select('id, status')
      .maybeSingle();
    if (error) throw error;
    if (!project) {
      return jsonError(409, cancel ? 'Only a running project can be cancelled.' : 'Only a cancelled project can be reopened.');
    }

    await auditAdmin({
      // The log's target id is a uuid; a project's is a number.
      actorId: user.id, actorEmail: user.email, action: cancel ? 'project_cancelled' : 'project_reopened',
      targetType: 'campaign_project',
      metadata: { project_id: Number(id), reason, before: cancel ? 'active' : 'cancelled', after: project.status }, req,
    });

    return adminJson(req, { project });
  } catch (error) {
    return jsonError(500, 'Could not change this project', error);
  }
}
