import { NextResponse } from 'next/server';
import { z } from 'zod';
import { paymentDue } from '@influnet/core';
import { withAuth, jsonError } from '@/lib/api';
import { enforceRateLimit } from '@/lib/rate-limit';
import { captureServer } from '@/lib/analytics-server';
import {
  isRazorpayConfigured,
  razorpayPublicKeyId,
  createRazorpayOrder,
  RazorpayError,
} from '@/lib/payments/razorpay';
import { reconcileProjectPayments } from '@/lib/payments/project-payment';
import { outsidePaymentClaims } from '@/lib/payments/outside-payment';
import { serviceRoleClient } from '@/lib/supabase/service';

/**
 * Ask Razorpay about this project's unpaid orders and settle any it captured.
 * The webhook is the normal path; this is the backstop for when it never
 * arrives (see lib/payments/project-payment.ts). Only call after the
 * participant check. Returns how many payments it settled.
 */
async function reconcile(projectId: number): Promise<number> {
  const admin = serviceRoleClient();
  return admin ? reconcileProjectPayments(admin, projectId) : 0;
}

// Razorpay's Orders API can take a couple of seconds.
export const maxDuration = 30;

/** How long an unpaid order is offered again instead of making a new one. */
const ORDER_REUSE_MS = 30 * 60_000;

const CreateOrderSchema = z.object({
  stage_key: z.enum(['advance_payment', 'final_payment', 'quick_payment']),
  // Amount is NEVER taken from the client — the gate represents the AGREED
  // sum changing hands, so the payer doesn't get to choose it (see below).
  // This field only exists so a mismatched value can be rejected outright
  // rather than silently substituted, in case a caller sends one anyway.
  amount_rupees: z.number().positive().max(10_000_000).optional(),
});

// GET: report whether in-app payments are available (drives the UI mode), and
// settle any unpaid order Razorpay has in fact captured. Web and mobile both
// call this when a project's payment stage opens, so a payment whose webhook
// was lost is picked up just by looking at the project — the installed apps
// get this without an update. `settled` > 0 tells the caller to refetch.
//
// This handler never used to read the project id at all, so it answered any
// authenticated caller — the one project sub-route with no participation check.
// Nothing is disclosed by it (the key is the PUBLISHABLE one, already public to
// every signed-in user), so it was never an IDOR. It is checked anyway: a
// reader auditing this directory should not have to work out which routes are
// deliberately open, and "every /api/projects/[id]/* route verifies membership"
// is a much easier rule to keep true than a list of exceptions.
export async function GET(req: Request, context: { params: Promise<{ id: string }> }) {
  const auth = await withAuth(req);
  if (!auth.ok) return auth.res;
  const { supabase, user } = auth;

  const { id } = await context.params;
  const projectId = parseInt(id, 10);
  if (Number.isNaN(projectId)) return jsonError(400, 'Invalid project id');

  const { data: project } = await supabase
    .from('campaign_projects')
    .select('owner_user_id, counterparty_user_id')
    .eq('id', projectId)
    .maybeSingle();

  if (!project) return jsonError(404, 'Project not found');
  if (project.owner_user_id !== user.id && project.counterparty_user_id !== user.id) {
    return jsonError(403, 'Forbidden');
  }

  const settled = await reconcile(projectId);
  const claims = await outsidePaymentClaims(supabase, projectId);

  return NextResponse.json({
    configured: isRazorpayConfigured(),
    key_id: isRazorpayConfigured() ? razorpayPublicKeyId() : null,
    settled,
    claims,
  });
}

// POST: create a Razorpay order for a project's payment gate. Only the business
// (project owner / payer) may initiate. Returns the order + public key so the
// browser can open Razorpay Checkout. The webhook confirms capture.
export async function POST(req: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const auth = await withAuth(req, { fresh: true });
    if (!auth.ok) return auth.res;
    const { supabase, user } = auth;

    if (!isRazorpayConfigured()) {
      // Manual mode — the client should mark the gate item done instead.
      return jsonError(503, 'In-app payments are not enabled. Record the payment manually (off-platform).');
    }

    // strict: this is the money path. If Upstash is configured but unreachable,
    // refuse rather than drop to the per-instance counter — with N replicas
    // that silently becomes an N× limit. A 429 the user retries in a minute is
    // a far better failure than an unbounded order-creation rate.
    const limited = await enforceRateLimit(req, {
      bucket: 'payments:create',
      limit: 12,
      windowMs: 60_000,
      key: user.id,
      strict: true,
    });
    if (limited) return limited;

    const { id } = await context.params;
    const projectId = parseInt(id, 10);
    if (Number.isNaN(projectId)) return jsonError(400, 'Invalid project id');

    const parsed = CreateOrderSchema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) {
      return NextResponse.json({ error: 'Validation failed', details: parsed.error.format() }, { status: 400 });
    }
    const { stage_key, amount_rupees } = parsed.data;

    // Only the project owner (business) is the payer, and only for their project.
    const { data: project, error: projErr } = await supabase
      .from('campaign_projects')
      .select('id, status, owner_user_id, counterparty_user_id, budget, advance_amount')
      .eq('id', projectId)
      .single();
    if (projErr || !project) return jsonError(404, 'Project not found');
    if (project.owner_user_id !== user.id) {
      return jsonError(403, 'Only the business account can initiate a payment');
    }
    // Deletion hardening: no payments on a cancelled project.
    if (project.status === 'cancelled') {
      return jsonError(409, 'This project has been cancelled. No further payments can be made.');
    }

    // Resolve amount (rupees) from the AGREED terms, never from the client —
    // otherwise a payer could open the advance gate by paying ₹1 through a
    // genuine Razorpay checkout while the creator waits on the real deposit.
    // advance_payment = the agreed advance (or the full budget if no advance
    // was set); final_payment = whatever of the budget the advance didn't cover;
    // quick_payment = the full budget (short flows have no advance).
    const rupees = paymentDue(stage_key, project);

    // A payment Razorpay captured but we never heard about must not be charged
    // a second time — which is exactly what happened on 2026-10-15. Settle any
    // such order first; if that (or anything earlier) opened this stage's
    // gate, there is nothing left to pay.
    await reconcile(projectId);
    const { data: openGate } = await supabase
      .from('project_stage_items')
      .select('id, done_at')
      .eq('project_id', projectId)
      .eq('stage_key', stage_key)
      .eq('is_gate', true)
      .limit(1)
      .maybeSingle();
    if (openGate?.done_at) {
      return jsonError(409, 'This payment has already been received. Refresh to see the next step.');
    }

    // The brand already said it paid this another way. Taking the money again
    // through Razorpay would charge it twice.
    const { data: waiting } = await supabase
      .from('project_payment_claims')
      .select('id')
      .eq('project_id', projectId)
      .eq('stage_key', stage_key)
      .eq('status', 'pending')
      .limit(1)
      .maybeSingle();
    if (waiting) {
      return jsonError(409, 'You said you already paid this another way. Take that back first to pay with Razorpay.');
    }

    if (rupees == null) {
      return jsonError(400, 'No agreed amount is set for this stage — agree the terms first.');
    }
    const amountPaise = Math.round(rupees * 100);

    // If a caller sends an amount anyway, it must match what we just derived —
    // reject rather than silently using either value.
    if (amount_rupees != null && Math.round(amount_rupees * 100) !== amountPaise) {
      return jsonError(400, `This stage requires the agreed amount of ₹${rupees.toLocaleString('en-IN')}.`);
    }

    // Asked again for a payment that was just started (a second tab, a closed
    // checkout, a double tap): hand back the same order. Razorpay takes money
    // for an order once, so one order cannot be paid twice; two orders can.
    const { data: recent } = await supabase
      .from('project_payments')
      .select('razorpay_order_id, currency')
      .eq('project_id', projectId)
      .eq('stage_key', stage_key)
      .eq('payer_id', user.id)
      .eq('amount', amountPaise)
      .eq('status', 'created')
      .not('razorpay_order_id', 'is', null)
      .gte('created_at', new Date(Date.now() - ORDER_REUSE_MS).toISOString())
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (recent?.razorpay_order_id) {
      return NextResponse.json({
        order_id: recent.razorpay_order_id,
        amount: amountPaise,
        currency: recent.currency ?? 'INR',
        key_id: razorpayPublicKeyId(),
      });
    }

    let order;
    try {
      order = await createRazorpayOrder({
        amount: amountPaise,
        currency: 'INR',
        receipt: `proj_${projectId}_${stage_key}`,
        notes: { project_id: String(projectId), stage_key, payer_id: user.id },
      });
    } catch (e) {
      if (e instanceof RazorpayError) return jsonError(e.status >= 500 ? 502 : e.status, 'Could not start the payment. Please try again.', e);
      throw e;
    }

    // Ledger row (status 'created'); the webhook flips it to 'paid'.
    const { error: insErr } = await supabase.from('project_payments').insert({
      project_id: projectId,
      stage_key,
      amount: amountPaise,
      currency: 'INR',
      status: 'created',
      payer_id: user.id,
      razorpay_order_id: order.id,
      notes: { receipt: order.receipt },
    });
    if (insErr) {
      // Degrade gracefully if the ledger table isn't migrated yet — the order
      // still exists in Razorpay and the webhook is idempotent.
      if (insErr.code !== 'PGRST205') {
        return jsonError(500, 'Could not record the payment order', insErr);
      }
    }

    captureServer('payment_started', user.id, {
      project_id: projectId, stage_key, amount_paise: amountPaise,
    }, req);

    return NextResponse.json({
      order_id: order.id,
      amount: order.amount,
      currency: order.currency,
      key_id: razorpayPublicKeyId(),
    });
  } catch (error: any) {
    return jsonError(500, 'Internal server error', error);
  }
}
