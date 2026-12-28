import { NextResponse } from 'next/server';
import QRCode from 'qrcode';
import { z } from 'zod';
import { jsonError } from '@/lib/api';
import { enforceRateLimit } from '@/lib/rate-limit';
import { serviceRoleClient } from '@/lib/supabase/service';
import {
  isPayToken, loadPaymentDetails, monthsText, proPaymentStep, rupeesText, tellProTeam, upiLink,
} from '@/lib/payments/pro-payment';

/**
 * The payment page for a Pro request (migration 236). The unguessable token in
 * the link is the only key, so it opens from the app, an email or WhatsApp
 * without signing in. It can show what to pay and take a receipt, never give Pro.
 *
 * GET  → { step, name, months, amount_paise, message, problem, upi, bank_details }
 *        `upi` is { id, name, link, qr } or null, and both are null unless `step` is `pay`.
 * POST { method, reference?, receipt_path? } → { ok } "I have paid"
 */
const Body = z.object({
  method: z.enum(['upi', 'bank_transfer']),
  reference: z.string().trim().max(100).optional(),
  receipt_path: z.string().max(200).optional(),
});
const NOT_FOUND = 'This payment link is not valid. Ask the Influnet team for a new one.';

export async function GET(req: Request, context: { params: Promise<{ token: string }> }) {
  try {
    const limited = await enforceRateLimit(req, { bucket: 'pay:view', limit: 60, windowMs: 60_000 });
    if (limited) return limited;
    const { token } = await context.params;
    if (!isPayToken(token)) return jsonError(404, NOT_FOUND);
    const admin = serviceRoleClient();
    if (!admin) return jsonError(503, 'Payments are not available right now.');

    const { data: r, error } = await admin
      .from('subscription_requests')
      .select('id, user_id, months, status, amount_paise, payment_sent_at, payment_message, receipt_at, receipt_problem')
      .eq('pay_token', token)
      .maybeSingle();
    if (error) return jsonError(500, 'Could not load this payment', error);
    if (!r) return jsonError(404, NOT_FOUND);

    const step = proPaymentStep(r);
    const { data: person } = await admin.from('profiles').select('name').eq('id', r.user_id).maybeSingle();

    let upi: { id: string; name: string; link: string; qr: string } | null = null;
    let bank: string | null = null;
    if (step === 'pay') {
      const d = await loadPaymentDetails(admin);
      bank = d.bank_details;
      if (d.upi_id) {
        const name = d.payee_name || 'Influnet';
        const link = upiLink({
          upiId: d.upi_id, payeeName: name, amountPaise: r.amount_paise,
          note: `Influnet Pro ${r.id.slice(0, 6)}`,
        });
        upi = { id: d.upi_id, name, link, qr: await QRCode.toDataURL(link, { margin: 2, width: 560, errorCorrectionLevel: 'M' }) };
      }
    }
    return NextResponse.json({
      step,
      // Anyone holding the link can read this, so the first name only.
      name: person?.name?.trim().split(/\s+/)[0] || null,
      months: r.months,
      amount_paise: r.amount_paise,
      message: r.payment_message,
      problem: step === 'pay' ? r.receipt_problem : null,
      upi,
      bank_details: bank,
    }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    return jsonError(500, 'Could not load this payment', error);
  }
}

export async function POST(req: Request, context: { params: Promise<{ token: string }> }) {
  try {
    const limited = await enforceRateLimit(req, { bucket: 'pay:submit', limit: 10, windowMs: 60_000 });
    if (limited) return limited;
    const { token } = await context.params;
    if (!isPayToken(token)) return jsonError(404, NOT_FOUND);
    const parsed = Body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return jsonError(400, 'Choose how you paid.');
    const { method, reference, receipt_path } = parsed.data;
    if (!receipt_path && !reference) return jsonError(400, 'Add the receipt, or type the payment ID.');

    const admin = serviceRoleClient();
    if (!admin) return jsonError(503, 'Payments are not available right now.');
    const { data: r, error: readErr } = await admin
      .from('subscription_requests')
      .select('id, user_id, months, status, amount_paise, payment_sent_at, receipt_at')
      .eq('pay_token', token)
      .maybeSingle();
    if (readErr) return jsonError(500, 'Could not send this. Please try again.', readErr);
    if (!r) return jsonError(404, NOT_FOUND);
    const step = proPaymentStep(r);
    if (step === 'checking' || step === 'done') return NextResponse.json({ ok: true });
    if (step !== 'pay') return jsonError(409, 'This request is closed. Contact the Influnet team.');
    if (receipt_path && (!receipt_path.startsWith(`${r.id}/`) || receipt_path.includes('..'))) {
      return jsonError(400, 'That receipt could not be used. Add it again.');
    }

    const { data: saved, error } = await admin
      .from('subscription_requests')
      .update({
        paid_method: method, paid_reference: reference || null, receipt_path: receipt_path ?? null,
        receipt_at: new Date().toISOString(), receipt_problem: null,
      })
      .eq('id', r.id)
      .in('status', ['pending', 'contacted'])
      .is('receipt_at', null)
      .select('id');
    if (error) return jsonError(500, 'Could not send this. Please try again.', error);
    // Nothing changed: a second tap got here first, and that one told the team.
    if (saved?.length) {
      const { data: person } = await admin.from('profiles').select('name').eq('id', r.user_id).maybeSingle();
      await tellProTeam(
        `${person?.name || 'A creator'} paid ${rupeesText(r.amount_paise)} for Pro`,
        `Check the receipt for ${monthsText(r.months)} and give them Pro.`,
      );
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    return jsonError(500, 'Could not send this. Please try again.', error);
  }
}
