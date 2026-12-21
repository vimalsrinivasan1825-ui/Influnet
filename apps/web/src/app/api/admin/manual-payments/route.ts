import { z } from 'zod';
import { adminJson, jsonError, withAdmin } from '@/lib/api';
import { allows } from '@/lib/admin-access';
import { auditAdmin } from '@/lib/admin-audit';
import { customerByEmail, type Customer } from '@/lib/admin-lookup';

/**
 * Money taken outside Razorpay: UPI, cash, bank transfer (migration 211).
 * Writes down a payment that already happened; it moves no money and never
 * opens a project's payment gate, which only Razorpay's confirmation does.
 *
 * POST   { payer_name | email, purpose, amount_paise, method, paid_on,
 *          reference?, project_id?, note?, pro_until? } → { id, pro }
 *          `pro_until` (a day) also gives that creator Pro to the end of it.
 * DELETE { id, reason } → { ok }  voids it. The row stays in the books, and any
 *          Pro it gave stays until ended from Premium subscribers.
 */
const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick a date');
const PaymentSchema = z.object({
  payer_name: z.string().trim().max(120).optional(),
  email: z.string().email().optional(),
  purpose: z.enum(['pro', 'project', 'event', 'other']),
  project_id: z.number().int().positive().nullable().optional(),
  amount_paise: z.number().int().positive('Enter the amount received').max(100_000_000_000),
  method: z.enum(['upi', 'bank_transfer', 'cash', 'cheque', 'card', 'other']),
  reference: z.string().trim().max(120).optional(),
  paid_on: Day,
  pro_until: Day.nullable().optional(),
  note: z.string().trim().max(500).optional(),
});

const istToday = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);

export async function POST(req: Request) {
  try {
    const auth = await withAdmin(req);
    if (!auth.ok) return auth.res;
    const { supabase, user } = auth;
    const parsed = PaymentSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return jsonError(400, parsed.error.issues[0]?.message ?? 'Validation failed');
    const b = parsed.data;
    if (b.paid_on > istToday()) return jsonError(400, 'The payment date cannot be in the future');

    let customer: Customer | null = null;
    if (b.email) {
      const found = await customerByEmail(supabase, b.email);
      if ('problem' in found) return jsonError(found.status, found.problem);
      customer = found.customer;
    }
    const payer = b.payer_name || customer?.name;
    if (!payer) return jsonError(400, 'Who paid? Enter a name or their account email');

    // Everything about the Pro part is checked before anything is written.
    let pro: Record<string, unknown> | null = null;
    let proUntil: string | null = null;
    if (b.pro_until) {
      if (b.purpose !== 'pro') return jsonError(400, 'Pro days only go with a Pro payment');
      if (!allows(auth.access, 'subscribers', 'manage')) return jsonError(403, 'You can record payments, but not give Pro');
      if (!customer) return jsonError(400, "Enter the creator's account email to give Pro");
      if (customer.role !== 'influencer') return jsonError(400, 'Pro applies to creator accounts only');
      const end = new Date(`${b.pro_until}T23:59:59+05:30`);
      if (end.getTime() <= Date.now()) return jsonError(400, 'The Pro end date must be in the future');
      proUntil = end.toISOString();

      const { data: current, error } = await supabase
        .from('subscriptions')
        .select('manual, razorpay_subscription_id, status, starts_at, current_period_end')
        .eq('user_id', customer.id)
        .maybeSingle();
      if (error) return jsonError(500, "Could not check this creator's plan", error);
      const live = !!current?.current_period_end && new Date(current.current_period_end) > new Date();
      if (current && !current.manual && current.razorpay_subscription_id) {
        return jsonError(409, 'This creator has an online subscription. Record the payment without Pro days');
      }
      if (live && new Date(current!.current_period_end) > end) {
        return jsonError(409, 'This creator already has Pro for longer than that');
      }
      pro = {
        user_id: customer.id, tier: 'pro', status: 'active', manual: true,
        starts_at: live && current?.starts_at ? current.starts_at : new Date().toISOString(),
        current_period_end: proUntil, grace_until: null, cancel_at_period_end: true,
        granted_by: user.id, grant_note: b.reference ? `Paid by ${b.method}, ref ${b.reference}` : `Paid by ${b.method}`,
      };
    }

    const { data: row, error } = await supabase
      .from('manual_payments')
      .insert({
        user_id: customer?.id ?? null, payer_name: payer, purpose: b.purpose,
        project_id: b.purpose === 'project' ? b.project_id ?? null : null,
        amount_paise: b.amount_paise, method: b.method, reference: b.reference || null,
        paid_on: b.paid_on, pro_until: proUntil, note: b.note || null, recorded_by: user.id,
      })
      .select('id')
      .single();
    if (error?.code === '23505') return jsonError(409, 'A payment with that reference is already recorded');
    if (error?.code === '23503') return jsonError(400, 'No project with that number');
    if (error) return jsonError(500, 'Could not save this payment', error);

    if (pro) {
      const { error: proErr } = await supabase.from('subscriptions').upsert(pro, { onConflict: 'user_id' });
      if (proErr) {
        // Take the just-made row back, so trying again is not refused as a repeat.
        await supabase.from('manual_payments').delete().eq('id', row.id);
        return jsonError(500, 'Could not give Pro, so nothing was saved. Please try again', proErr);
      }
    }
    await auditAdmin({
      actorId: user.id, actorEmail: user.email, action: 'manual_payment_recorded',
      targetId: customer?.id ?? row.id, targetType: customer ? 'user' : 'manual_payment',
      metadata: { payment_id: row.id, amount_paise: b.amount_paise, method: b.method, purpose: b.purpose, pro_until: proUntil }, req,
    });
    return adminJson(req, { id: row.id, pro: !!pro }, { status: 201 });
  } catch (error) {
    return jsonError(500, 'Could not save this payment', error);
  }
}

export async function DELETE(req: Request) {
  try {
    const auth = await withAdmin(req);
    if (!auth.ok) return auth.res;
    const parsed = z
      .object({ id: z.string().uuid(), reason: z.string().trim().min(1).max(300) })
      .safeParse(await req.json().catch(() => null));
    if (!parsed.success) return jsonError(400, 'Say why this payment is being voided');
    const { data, error } = await auth.supabase
      .from('manual_payments')
      .update({ voided_at: new Date().toISOString(), voided_by: auth.user.id, void_reason: parsed.data.reason })
      .eq('id', parsed.data.id)
      .is('voided_at', null)
      .select('id, amount_paise');
    if (error) return jsonError(500, 'Could not void this payment', error);
    if (!data?.length) return jsonError(404, 'That payment is already voided');
    await auditAdmin({
      actorId: auth.user.id, actorEmail: auth.user.email, action: 'manual_payment_voided',
      targetId: parsed.data.id, targetType: 'manual_payment',
      metadata: { reason: parsed.data.reason, amount_paise: data[0].amount_paise }, req,
    });
    return adminJson(req, { ok: true });
  } catch (error) {
    return jsonError(500, 'Could not void this payment', error);
  }
}
