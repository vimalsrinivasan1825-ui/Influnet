import { NextResponse } from 'next/server';
import { z } from 'zod';
import { withAuth, jsonError } from '@/lib/api';
import { enforceRateLimit } from '@/lib/rate-limit';
import { serviceRoleClient } from '@/lib/supabase/service';
import { subscriptionsEnabled } from '@/lib/entitlements';
import { logger } from '@/lib/logger';
import { monthsText, payPath, proPaymentStep, rupeesText, tellProTeam } from '@/lib/payments/pro-payment';

/**
 * Manual subscription requests (migration 212).
 *
 * A creator who would rather pay the team directly asks here; the team calls
 * them, takes the money, and approves the request from the console, which
 * grants Pro for the agreed months.
 *
 * GET    → { request }  the caller's latest request, or null. `request.payment` is
 *          { step, amount_paise, message, problem, sent_at, pay_path } once the
 *          team has sent a payment card (migration 236), else null
 * POST   { months?, contactPhone?, note?, offer? } → { request }  while the special
 *          price is open to them, up to a year asked for becomes that offer
 *          (migration 280). `offer: true` says the screen showed it: if it is gone
 *          the answer is 409 `code: 'price_changed'` and nothing is sent
 * DELETE → { ok }       withdraw the caller's open request
 *
 * Users only ever READ their own rows through RLS; writes go through here with
 * the service role, so a user cannot set their own request to `approved`.
 */
const Body = z.object({
  months: z.number().int().min(1).max(24).optional(),
  contactPhone: z.string().trim().max(40).optional(),
  note: z.string().trim().max(1000).optional(),
  offer: z.boolean().optional(),
});
/** Somebody who asks for longer than the offer lasts wants something else. */
const OFFER_UP_TO_MONTHS = 12;

const COLUMNS = 'id, months, contact_phone, note, status, created_at, updated_at, handled_at';
const PAYMENT_COLUMNS = 'amount_paise, pay_token, payment_sent_at, payment_message, receipt_at, receipt_problem';

export async function GET(req: Request) {
  try {
    const auth = await withAuth(req);
    if (!auth.ok) return auth.res;
    const { data, error } = await auth.supabase
      .from('subscription_requests')
      .select(`${COLUMNS}, ${PAYMENT_COLUMNS}`)
      .eq('user_id', auth.user.id)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) return jsonError(500, 'Could not load your request', error);
    let request = null;
    if (data) {
      const { amount_paise, pay_token, payment_sent_at, payment_message, receipt_at, receipt_problem, ...rest } = data as any;
      request = {
        ...rest,
        payment: pay_token && payment_sent_at
          ? {
              step: proPaymentStep({ status: rest.status, payment_sent_at, receipt_at }),
              amount_paise, message: payment_message, problem: receipt_problem, sent_at: payment_sent_at,
              pay_path: payPath(pay_token),
            }
          : null,
      };
    }
    return NextResponse.json({ request }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    return jsonError(500, 'Could not load your request', error);
  }
}

export async function POST(req: Request) {
  try {
    const auth = await withAuth(req);
    if (!auth.ok) return auth.res;
    const { user, role } = auth;

    const limited = await enforceRateLimit(req, {
      bucket: 'billing:request',
      limit: 5,
      windowMs: 60 * 60_000,
      key: user.id,
    });
    if (limited) return limited;

    if (!subscriptionsEnabled()) return jsonError(409, 'Plans are not available yet');
    if (role !== 'influencer') return jsonError(403, 'Pro is for creator accounts');

    const parsed = Body.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) return jsonError(400, parsed.error.issues[0]?.message ?? 'Validation failed');

    const admin = serviceRoleClient();
    if (!admin) return jsonError(503, 'Requests are unavailable right now');

    const { data, error } = await admin
      .from('subscription_requests')
      .insert({
        user_id: user.id,
        months: parsed.data.months ?? 1,
        contact_phone: parsed.data.contactPhone || null,
        note: parsed.data.note || null,
      })
      .select(COLUMNS)
      .single();
    if (error) {
      if ((error as { code?: string }).code === '23505') {
        return jsonError(409, 'You already have a request open. The team will reach out soon.');
      }
      return jsonError(500, 'Could not send your request', error);
    }
    let price = '';
    if (parsed.data.offer || data.months <= OFFER_UP_TO_MONTHS) {
      const { data: got, error: offerErr } = await (admin.rpc as any)('claim_pro_offer', { p_request: data.id });
      if (got) {
        data.months = got.months;
        price = ` for ${rupeesText(got.paise)}, the special offer`;
      } else {
        const over = offerErr?.message?.includes('offer_over');
        if (!over) logger.error('could not give the Pro offer to a request', { request: data.id, err: offerErr?.message });
        if (parsed.data.offer) {
          // They pressed a button that named a price. Do not send a different one.
          await admin.from('subscription_requests').delete().eq('id', data.id);
          return over
            ? NextResponse.json({ error: 'The price has changed. Please look at it again.', code: 'price_changed' }, { status: 409 })
            : jsonError(500, 'Could not send your request');
        }
      }
    }
    const { data: person } = await admin.from('profiles').select('name').eq('id', user.id).maybeSingle();
    await tellProTeam(`${person?.name || 'A creator'} asked for Pro`, `They want ${monthsText(data.months)}${price}. Send them a payment card.`);
    return NextResponse.json({ request: { ...data, payment: null } }, { status: 201 });
  } catch (error) {
    return jsonError(500, 'Could not send your request', error);
  }
}

export async function DELETE(req: Request) {
  try {
    const auth = await withAuth(req);
    if (!auth.ok) return auth.res;
    const admin = serviceRoleClient();
    if (!admin) return jsonError(503, 'Requests are unavailable right now');
    const { data, error } = await admin
      .from('subscription_requests')
      .update({ status: 'cancelled' })
      .eq('user_id', auth.user.id)
      .in('status', ['pending', 'contacted'])
      // A sent receipt means they paid: withdrawing would lose their money.
      .is('receipt_at', null)
      .select('id');
    if (error) return jsonError(500, 'Could not withdraw your request', error);
    if (!data?.length) return jsonError(409, 'There is no request to withdraw, or we are already checking your payment');
    return NextResponse.json({ ok: true });
  } catch (error) {
    return jsonError(500, 'Could not withdraw your request', error);
  }
}
