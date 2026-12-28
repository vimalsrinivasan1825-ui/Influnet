import { z } from 'zod';
import { adminJson, jsonError, withAdmin, withSuperAdmin } from '@/lib/api';
import { auditAdmin } from '@/lib/admin-audit';
import { loadPaymentDetails, UPI_ID } from '@/lib/payments/pro-payment';

/**
 * Where customers pay for Pro: the UPI ID and bank details on every payment
 * page (migration 236).
 *
 * GET → { details: { upi_id, payee_name, bank_details }, can_edit }
 * PUT { upi_id, payee_name, bank_details } → { ok }  super admin only: whoever
 *     changes this decides whose account the money lands in.
 */
const Body = z.object({
  upi_id: z.string().trim().regex(UPI_ID, 'That UPI ID does not look right. It should be like name@bank').or(z.literal('')),
  payee_name: z.string().trim().max(80),
  bank_details: z.string().trim().max(600),
});

export async function GET(req: Request) {
  try {
    const auth = await withAdmin(req);
    if (!auth.ok) return auth.res;
    return adminJson(req, { details: await loadPaymentDetails(auth.supabase), can_edit: auth.access.tier === 'super' });
  } catch (error) {
    return jsonError(500, 'Could not load the payment details', error);
  }
}

export async function PUT(req: Request) {
  try {
    const auth = await withSuperAdmin(req);
    if (!auth.ok) return auth.res;
    const parsed = Body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return jsonError(400, parsed.error.issues[0]?.message ?? 'Validation failed');
    const b = parsed.data;
    if (!b.upi_id && !b.bank_details) return jsonError(400, 'Add a UPI ID or bank details');
    if (b.upi_id && !b.payee_name) return jsonError(400, 'Add the name on the UPI account');

    const before = await loadPaymentDetails(auth.supabase);
    const { error } = await auth.supabase.from('pro_payment_details').upsert({
      id: true, upi_id: b.upi_id || null, payee_name: b.payee_name || null, bank_details: b.bank_details || null,
      updated_by: auth.user.id, updated_at: new Date().toISOString(),
    });
    if (error) return jsonError(500, 'Could not save the payment details', error);
    await auditAdmin({
      actorId: auth.user.id, actorEmail: auth.user.email, action: 'pro_payment_details_updated',
      targetType: 'pro_payment_details',
      metadata: { from_upi: before.upi_id, to_upi: b.upi_id || null, bank_changed: (before.bank_details ?? '') !== b.bank_details }, req,
    });
    return adminJson(req, { ok: true });
  } catch (error) {
    return jsonError(500, 'Could not save the payment details', error);
  }
}
