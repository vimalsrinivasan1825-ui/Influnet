import { z } from 'zod';
import { adminJson, jsonError, withAdmin } from '@/lib/api';
import { auditAdmin } from '@/lib/admin-audit';
import { customerByEmail } from '@/lib/admin-lookup';

/**
 * Calls the team makes and takes (migration 211). The list is the `calls`
 * insight report.
 *
 * POST   { contact_name, outcome, purpose, direction, email?, contact_phone?,
 *          duration_minutes?, notes?, follow_up_on?, called_at? } → { call }
 * PATCH  { id, follow_up_done?, follow_up_on?, outcome?, notes? } → { ok }
 * DELETE { id } → { ok }   the person who logged it, or a super admin
 */
const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const Outcome = z.enum(['connected', 'no_answer', 'busy', 'call_back', 'converted', 'not_interested', 'wrong_number']);
const CallSchema = z.object({
  contact_name: z.string().trim().min(1, 'Who was the call with?').max(120),
  contact_phone: z.string().trim().max(40).optional(),
  email: z.string().email().optional(),
  direction: z.enum(['outgoing', 'incoming']).default('outgoing'),
  purpose: z.enum(['onboarding', 'sales', 'renewal', 'payment', 'support', 'first_collab', 'other']),
  outcome: Outcome,
  duration_minutes: z.number().int().min(0).max(600).nullable().optional(),
  notes: z.string().trim().max(2000).optional(),
  follow_up_on: Day.nullable().optional(),
  called_at: z.string().datetime({ offset: true }).optional(),
});
const PatchSchema = z
  .object({
    id: z.string().uuid(),
    follow_up_done: z.boolean().optional(),
    follow_up_on: Day.nullable().optional(),
    outcome: Outcome.optional(),
    notes: z.string().trim().max(2000).nullable().optional(),
  })
  .strict();

export async function POST(req: Request) {
  try {
    const auth = await withAdmin(req);
    if (!auth.ok) return auth.res;
    const parsed = CallSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return jsonError(400, parsed.error.issues[0]?.message ?? 'Validation failed');
    const { email, ...call } = parsed.data;
    if (call.called_at && new Date(call.called_at).getTime() > Date.now() + 5 * 60_000) {
      return jsonError(400, 'The call cannot be in the future');
    }

    let userId: string | null = null;
    if (email) {
      const found = await customerByEmail(auth.supabase, email);
      if ('problem' in found) return jsonError(found.status, found.problem);
      userId = found.customer.id;
    }

    const { data, error } = await auth.supabase
      .from('admin_calls')
      .insert({ ...call, contact_phone: call.contact_phone || null, notes: call.notes || null, user_id: userId, called_by: auth.user.id })
      .select('id')
      .single();
    if (error) return jsonError(500, 'Could not save this call', error);
    await auditAdmin({
      actorId: auth.user.id, actorEmail: auth.user.email, action: 'call_logged',
      targetId: userId ?? data.id, targetType: userId ? 'user' : 'call',
      metadata: { purpose: call.purpose, outcome: call.outcome }, req,
    });
    return adminJson(req, { call: data }, { status: 201 });
  } catch (error) {
    return jsonError(500, 'Could not save this call', error);
  }
}

export async function PATCH(req: Request) {
  try {
    const auth = await withAdmin(req);
    if (!auth.ok) return auth.res;
    const parsed = PatchSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return jsonError(400, parsed.error.issues[0]?.message ?? 'Validation failed');
    const { id, ...changes } = parsed.data;
    if (Object.keys(changes).length === 0) return jsonError(400, 'Nothing to change');
    const { data, error } = await auth.supabase.from('admin_calls').update(changes).eq('id', id).select('id');
    if (error) return jsonError(500, 'Could not update this call', error);
    if (!data?.length) return jsonError(404, 'That call is not there any more');
    await auditAdmin({
      actorId: auth.user.id, actorEmail: auth.user.email, action: 'call_updated',
      targetId: id, targetType: 'call', metadata: { fields: Object.keys(changes) }, req,
    });
    return adminJson(req, { ok: true });
  } catch (error) {
    return jsonError(500, 'Could not update this call', error);
  }
}

export async function DELETE(req: Request) {
  try {
    const auth = await withAdmin(req);
    if (!auth.ok) return auth.res;
    const parsed = z.object({ id: z.string().uuid() }).safeParse(await req.json().catch(() => null));
    if (!parsed.success) return jsonError(400, 'A call is required');
    let q = auth.supabase.from('admin_calls').delete().eq('id', parsed.data.id);
    if (auth.access.tier !== 'super') q = q.eq('called_by', auth.user.id);
    const { data, error } = await q.select('id');
    if (error) return jsonError(500, 'Could not delete this call', error);
    if (!data?.length) return jsonError(404, 'Only the person who logged a call can delete it');
    await auditAdmin({
      actorId: auth.user.id, actorEmail: auth.user.email, action: 'call_deleted',
      targetId: parsed.data.id, targetType: 'call', req,
    });
    return adminJson(req, { ok: true });
  } catch (error) {
    return jsonError(500, 'Could not delete this call', error);
  }
}
