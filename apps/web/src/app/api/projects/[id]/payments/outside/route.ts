import { NextResponse } from 'next/server';
import { z } from 'zod';
import { OUTSIDE_PAYMENT_METHODS, PAYMENT_STAGE_KEYS, flowOf, outsidePaymentWay } from '@influnet/core';
import { withAuth, jsonError } from '@/lib/api';
import { enforceRateLimit } from '@/lib/rate-limit';
import { captureServer } from '@/lib/analytics-server';
import { logActivity } from '@/lib/activity';
import { notifyUser } from '@/lib/notify';
import { profileNames, nameOf } from '@/lib/email/context';
import { captureException } from '@/lib/observability';
import { ensureStageItems } from '@/lib/stage-items-gate';

// A payment made outside Razorpay (migration 230). POST: the brand says it paid
// and how. PATCH: the creator confirms or refuses it, or the brand takes it
// back. The database functions decide who may do what and the amount; this
// route turns their refusals into words and tells the other side.

const methods = OUTSIDE_PAYMENT_METHODS.map((m) => m.key) as [string, ...string[]];
const ClaimSchema = z.object({
  stage_key: z.enum(PAYMENT_STAGE_KEYS),
  method: z.enum(methods),
  reference: z.string().trim().max(100).optional(),
  proof_path: z.string().max(200).optional(),
});
const AnswerSchema = z.object({
  claim_id: z.string().uuid(),
  action: z.enum(['confirm', 'reject', 'withdraw']),
  reason: z.string().trim().max(300).optional(),
});

const REFUSALS: Record<string, [number, string]> = {
  project_not_found: [404, 'Project not found'],
  claim_not_found: [404, 'That payment was not found.'],
  only_the_brand: [403, 'Only the brand can do this.'],
  only_the_creator: [403, 'Only the creator can confirm the money arrived.'],
  no_creator: [409, 'The creator’s account is gone, so nobody can confirm this payment.'],
  project_not_active: [409, 'This project is no longer active.'],
  not_at_this_stage: [409, 'The project is not at this payment step. Refresh and try again.'],
  already_paid: [409, 'This payment is already confirmed. Refresh to see the next step.'],
  already_waiting: [409, 'This payment is already waiting to be confirmed.'],
  already_answered: [409, 'This was already answered. Refresh to see it.'],
  no_amount: [400, 'No agreed amount is set for this step. Agree the terms first.'],
  bad_proof: [400, 'That screenshot could not be used. Add it again.'],
};
function refused(error: { message?: string }) {
  const known = Object.keys(REFUSALS).find((k) => error.message?.includes(k));
  return known ? jsonError(...REFUSALS[known]) : jsonError(500, 'Could not save this. Please try again.', error);
}

interface ProjectRow {
  id: number; title: string | null; flow_key: string | null;
  owner_user_id: string | null; counterparty_user_id: string | null;
}

async function open(req: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await withAuth(req);
  if (!auth.ok) return { res: auth.res };
  const limited = await enforceRateLimit(req, { bucket: 'payments:outside', limit: 20, windowMs: 60_000, key: auth.user.id });
  if (limited) return { res: limited };
  const projectId = parseInt((await context.params).id, 10);
  if (Number.isNaN(projectId)) return { res: jsonError(400, 'Invalid project id') };
  const { data } = await auth.supabase
    .from('campaign_projects')
    .select('id, title, flow_key, owner_user_id, counterparty_user_id')
    .eq('id', projectId)
    .maybeSingle();
  const project = data as ProjectRow | null;
  if (!project) return { res: jsonError(404, 'Project not found') };
  if (project.owner_user_id !== auth.user.id && project.counterparty_user_id !== auth.user.id) {
    return { res: jsonError(403, 'Forbidden') };
  }
  return { supabase: auth.supabase, user: auth.user, project };
}

/** Push, bell and email to the other side. Never undoes what was just saved. */
async function tell(project: ProjectRow, to: string | null, from: string, msg: { title: string; body: string; key: string; stage: string }) {
  if (!to) return;
  try {
    const names = await profileNames([to, from]);
    const link = `/dashboard/projects/${project.id}`;
    await notifyUser({
      userId: to, type: 'project_stage', title: msg.title, body: msg.body, link,
      email: {
        templateId: 'project_stage',
        // About money, so it goes at once and is not limited.
        category: 'payment',
        dedupeKey: msg.key,
        data: {
          recipientName: nameOf(names, to), projectName: project.title || 'your project',
          stage: msg.stage, actorName: nameOf(names, from), note: msg.body, dashboardUrl: link,
        },
      },
    });
  } catch (e) {
    captureException(e, { tags: { step: 'outside-payment-notify' } });
  }
}

export async function POST(req: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await open(req, context);
    if (ctx.res) return ctx.res;
    const { supabase, user, project } = ctx;
    const parsed = ClaimSchema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) return NextResponse.json({ error: 'Validation failed', details: parsed.error.format() }, { status: 400 });
    const { stage_key, method, reference, proof_path } = parsed.data;

    const { data: claimId, error } = await supabase.rpc('claim_outside_payment', {
      p_project_id: project.id, p_stage_key: stage_key, p_method: method,
      p_reference: reference || null, p_proof_path: proof_path || null,
    });
    if (error) return refused(error);

    const { data: claim } = await supabase
      .from('project_payment_claims').select('amount').eq('id', claimId as string).single();
    const money = `₹${((claim?.amount ?? 0) / 100).toLocaleString('en-IN')}`;
    await logActivity(supabase, {
      projectId: project.id, actorUserId: user.id, type: 'payment_claimed',
      summary: `Said they paid ${money} ${outsidePaymentWay(method)}`,
      metadata: { stage_key, method, claim_id: claimId },
    });
    await tell(project, project.counterparty_user_id, user.id, {
      title: `Did you get ${money}?`,
      body: `The brand says they paid ${money} ${outsidePaymentWay(method)}${project.title ? ` for “${project.title}”` : ''}. Check your account, then confirm.`,
      key: `payment_claimed:${claimId}`, stage: stage_key,
    });
    captureServer('payment_claimed', user.id, { project_id: project.id, stage_key, method, has_proof: !!proof_path }, req);
    return NextResponse.json({ claim_id: claimId });
  } catch (error: any) {
    return jsonError(500, 'Internal server error', error);
  }
}

export async function PATCH(req: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await open(req, context);
    if (ctx.res) return ctx.res;
    const { supabase, user, project } = ctx;
    const parsed = AnswerSchema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) return NextResponse.json({ error: 'Validation failed', details: parsed.error.format() }, { status: 400 });
    const { claim_id, action, reason } = parsed.data;

    // The claim has to belong to the project in the address.
    const { data: claim } = await supabase
      .from('project_payment_claims').select('stage_key, amount, method')
      .eq('id', claim_id).eq('project_id', project.id).maybeSingle();
    if (!claim) return jsonError(404, 'That payment was not found.');

    // Confirming ticks the payment step, which only exists once it was seeded.
    if (action === 'confirm') await ensureStageItems(supabase, project.id, flowOf(project));

    const { error } = await supabase.rpc('answer_outside_payment', {
      p_claim_id: claim_id, p_action: action, p_reason: reason || null,
    });
    if (error) return refused(error);

    const money = `₹${(claim.amount / 100).toLocaleString('en-IN')}`;
    const where = project.title ? ` for “${project.title}”` : '';
    if (action !== 'withdraw') {
      const confirmed = action === 'confirm';
      await logActivity(supabase, {
        projectId: project.id, actorUserId: user.id,
        type: confirmed ? 'payment_paid' : 'payment_rejected',
        summary: confirmed ? `Confirmed they received ${money}` : `Said ${money} has not arrived`,
        metadata: { stage_key: claim.stage_key, method: claim.method, claim_id },
      });
      await tell(project, project.owner_user_id, user.id, {
        title: confirmed ? `${money} confirmed` : `${money} not received yet`,
        body: confirmed
          ? `The creator confirmed your payment${where}. The payment step is done.`
          : `The creator says your payment${where} has not arrived.${reason ? ` They wrote: “${reason}”` : ' Check it and send it again.'}`,
        key: `payment_answered:${claim_id}`, stage: claim.stage_key,
      });
      captureServer(confirmed ? 'payment_claim_confirmed' : 'payment_claim_rejected', user.id, {
        project_id: project.id, stage_key: claim.stage_key, method: claim.method,
      }, req);
    }
    return NextResponse.json({ ok: true });
  } catch (error: any) {
    return jsonError(500, 'Internal server error', error);
  }
}
