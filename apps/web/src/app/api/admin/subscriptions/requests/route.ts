import { adminJson, jsonError, withAdmin } from '@/lib/api';
import { auditAdmin, type AdminAction } from '@/lib/admin-audit';
import { invalidateEntitlements } from '@/lib/entitlements';
import { notifyUser } from '@/lib/notify';
import {
  loadPaymentDetails, monthsText, newPayToken, payPath, proPaymentStep, RECEIPT_BUCKET, rupeesText,
} from '@/lib/payments/pro-payment';
import { z } from 'zod';

/**
 * Manual subscription requests, console side (migrations 212, 236).
 *
 * GET   ?status=open|all → { requests, counts, price_paise, offer }  `offer` is the
 *              special price { price_paise, period_days } while it is open, else null;
 *              a request with `offer_paise` set already has it (migration 280)
 * PATCH { id, action, … } → { ok, status, … }
 *   contacted  { note? }
 *   send_card  { amount_paise, months?, message?, offer? }  the creator gets a card
 *              in the app, a push and an email; → { pay_path } to share by hand.
 *              With `offer: true` the amount and the length are the offer's own
 *   ask_again  { note }  the receipt was wrong; they pay or upload again
 *   approve    { amount_paise?, method?, reference?, note?, starts_at?, ends_at?, months?, offer? }
 *              gives Pro and records the payment when there is an amount. Without
 *              `months` or `offer` it gives what the request already says
 *   decline    { note? }
 *
 * Section `subscribers` (path prefix `subscriptions`): GET needs view, PATCH
 * needs manage.
 */
const Amount = z.number().int().min(100, 'Enter the amount').max(100_000_000, 'That amount is too large');
const Note = z.string().trim().max(1000).optional();
const Months = z.number().int().min(1).max(24).optional();
const Patch = z.discriminatedUnion('action', [
  z.object({ id: z.string().uuid(), action: z.literal('contacted'), note: Note }),
  z.object({ id: z.string().uuid(), action: z.literal('decline'), note: Note }),
  z.object({
    id: z.string().uuid(), action: z.literal('send_card'), amount_paise: Amount,
    months: Months, message: z.string().trim().max(300).optional(), offer: z.boolean().optional(),
  }),
  z.object({
    id: z.string().uuid(), action: z.literal('ask_again'),
    note: z.string().trim().min(1, 'Say what is wrong, so they can fix it').max(300),
  }),
  z.object({
    id: z.string().uuid(), action: z.literal('approve'), note: Note,
    amount_paise: Amount.optional(), method: z.enum(['upi', 'bank_transfer', 'cash', 'other']).default('upi'),
    reference: z.string().trim().max(100).optional(), months: Months, offer: z.boolean().optional(),
    starts_at: z.string().datetime({ offset: true }).optional(), ends_at: z.string().datetime({ offset: true }).optional(),
  }),
]);

const OPEN = ['pending', 'contacted'];
const ALREADY_PAID = 'They have already sent a receipt. Refresh and check it first';
const RECEIPT_LINK_SECONDS = 60 * 60;

const REFUSALS: Record<string, [number, string]> = {
  request_not_found: [404, 'Request not found'],
  request_closed: [409, 'This request is already closed'],
  pays_automatically: [409, 'This account already pays automatically; no manual plan needed'],
  reference_used: [409, 'That payment ID is already recorded for another payment. Check it before giving Pro.'],
  bad_dates: [400, 'The end date must be after the start date'],
  offer_over: [409, 'The offer is not open for this creator any more. Choose a normal plan instead.'],
};

export async function GET(req: Request) {
  try {
    const auth = await withAdmin(req);
    if (!auth.ok) return auth.res;
    const { supabase, access } = auth;
    const status = new URL(req.url).searchParams.get('status') ?? 'open';

    let q = supabase
      .from('subscription_requests')
      .select('id, user_id, months, contact_phone, note, status, admin_note, handled_at, created_at, amount_paise, pay_token, payment_sent_at, payment_message, paid_method, paid_reference, receipt_path, receipt_at, receipt_problem, offer_paise')
      .order('created_at', { ascending: false })
      .limit(300);
    if (status === 'open') q = q.in('status', OPEN);
    const { data, error } = await q;
    if (error) return jsonError(500, 'Could not load requests', error);
    const rows = (data ?? []) as any[];

    const ids = [...new Set(rows.map((r) => r.user_id))];
    // A receipt is a picture of an amount, so it goes with the hidden money fields.
    const paths = access.hiddenFields.includes('money') ? [] : rows.map((r) => r.receipt_path).filter(Boolean);
    const [people, open, settings, links, offer] = await Promise.all([
      ids.length
        ? supabase.from('profiles').select('id, name, email, phone, is_test_user').in('id', ids)
        : { data: [] },
      supabase.from('subscription_requests').select('id', { count: 'exact', head: true }).in('status', OPEN),
      supabase.from('billing_settings').select('pro_price_paise, pro_gst_percent').maybeSingle(),
      paths.length ? supabase.storage.from(RECEIPT_BUCKET).createSignedUrls(paths, RECEIPT_LINK_SECONDS) : { data: [] },
      supabase.rpc('pro_offer_state'),
    ]);
    // What the customer pays: the team sends a card for this amount.
    const gst = Number((settings.data as any)?.pro_gst_percent ?? 0);
    const withGst = (paise: number) => paise + Math.round((paise * gst) / 100);
    const byId = new Map<string, any>((people.data ?? []).map((p: any) => [p.id, p]));
    const linkFor = new Map<string, string>((links.data ?? []).map((l: any) => [l.path, l.signedUrl]));

    return adminJson(req, {
      requests: rows.map(({ pay_token, receipt_path, ...r }) => ({
        ...r,
        step: proPaymentStep(r),
        pay_path: pay_token ? payPath(pay_token) : null,
        receipt_url: linkFor.get(receipt_path) ?? null,
        receipt_is_pdf: !!receipt_path?.endsWith('.pdf'),
        name: byId.get(r.user_id)?.name ?? null,
        email: byId.get(r.user_id)?.email ?? null,
        phone: r.contact_phone || byId.get(r.user_id)?.phone || null,
        is_test_user: !!byId.get(r.user_id)?.is_test_user,
      })),
      counts: { open: open.count ?? 0 },
      price_paise: settings.data?.pro_price_paise ? withGst(settings.data.pro_price_paise) : null,
      gst_percent: gst,
      offer: offer.data?.open ? { price_paise: withGst(offer.data.price_paise), period_days: offer.data.period_days } : null,
    });
  } catch (error) {
    return jsonError(500, 'Could not load requests', error);
  }
}

export async function PATCH(req: Request) {
  try {
    const auth = await withAdmin(req);
    if (!auth.ok) return auth.res;
    const { supabase, user } = auth;

    const parsed = Patch.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return jsonError(400, parsed.error.issues[0]?.message ?? 'Validation failed');
    const body = parsed.data;

    const { data: request, error: readErr } = await supabase
      .from('subscription_requests')
      .select('id, user_id, months, status, pay_token, payment_sent_at, receipt_at, receipt_path, offer_paise')
      .eq('id', body.id)
      .maybeSingle();
    if (readErr) return jsonError(500, 'Could not load the request', readErr);
    if (!request) return jsonError(404, 'Request not found');
    if (!OPEN.includes(request.status)) return jsonError(409, 'This request is already closed');

    const audit = (action: AdminAction, metadata: Record<string, unknown>) => auditAdmin({
      actorId: user.id, actorEmail: user.email, action, targetId: request.user_id, targetType: 'subscription',
      metadata: { subscription_request: body.id, ...metadata }, req,
    });
    const refuse = (error: { message?: string }, otherwise: string) => {
      const known = Object.keys(REFUSALS).find((k) => error.message?.includes(k));
      return known ? jsonError(...REFUSALS[known]) : jsonError(500, otherwise, error);
    };
    const handled = { handled_by: user.id, handled_at: new Date().toISOString() };

    if (body.action === 'send_card') {
      const details = await loadPaymentDetails(supabase);
      if (!details.upi_id && !details.bank_details) {
        return jsonError(409, 'Add your UPI ID or bank details first, under Payment details');
      }
      if (request.receipt_at) return jsonError(409, ALREADY_PAID);
      let months = body.months ?? request.months;
      let amount = body.amount_paise;
      // A console page from before the offer says nothing: the same amount and
      // length as the offer they already have means the offer.
      const useOffer = body.offer ?? (request.offer_paise === amount && months === request.months);
      if (useOffer) {
        const { data: got, error } = await supabase.rpc('claim_pro_offer', { p_request: body.id });
        if (error) return refuse(error, 'Could not use the offer');
        months = got.months;
        amount = got.paise;
      }
      const token = request.pay_token ?? newPayToken();
      const { data: sent, error } = await supabase
        .from('subscription_requests')
        .update({
          ...handled, status: 'contacted', months, amount_paise: amount, pay_token: token,
          ...(useOffer ? {} : { offer_paise: null, offer_days: null }),
          payment_message: body.message || null, payment_sent_at: new Date().toISOString(), receipt_problem: null,
        })
        .eq('id', body.id).in('status', OPEN).is('receipt_at', null)
        .select('id');
      if (error) return jsonError(500, 'Could not send the payment card', error);
      if (!sent?.length) return jsonError(409, ALREADY_PAID);

      const title = `Your Influnet Pro is ready: ${rupeesText(amount)}`;
      const text = body.message || `Pay for ${monthsText(months)} of Pro by UPI or bank transfer, then add your receipt.`;
      await notifyUser({
        userId: request.user_id, type: 'reminder', title, body: text, link: '/dashboard/billing',
        // The email goes straight to the payment page, which needs no sign-in.
        email: {
          category: 'payment', dedupeKey: `pro_card:${body.id}:${Date.now()}`,
          data: { title, body: text, link: payPath(token), ctaLabel: 'Pay for Pro' },
        },
      });
      await audit('pro_payment_card_sent', { amount_paise: amount, months, offer: useOffer });
      return adminJson(req, { ok: true, status: 'contacted', pay_path: payPath(token) });
    }

    if (body.action === 'ask_again') {
      const { data: reopened, error } = await supabase
        .from('subscription_requests')
        .update({ ...handled, receipt_at: null, receipt_path: null, paid_method: null, paid_reference: null, receipt_problem: body.note })
        .eq('id', body.id).in('status', OPEN).not('receipt_at', 'is', null)
        .select('id');
      if (error) return jsonError(500, 'Could not send it back', error);
      if (!reopened?.length) return jsonError(409, 'There is no receipt waiting. Refresh to see the latest');
      const title = 'Please check your Pro payment';
      await notifyUser({
        userId: request.user_id, type: 'reminder', title, body: body.note, link: '/dashboard/billing',
        email: {
          category: 'payment', dedupeKey: `pro_receipt_back:${body.id}:${Date.now()}`,
          data: { title, body: body.note, link: request.pay_token ? payPath(request.pay_token) : '/dashboard/billing', ctaLabel: 'Send it again' },
        },
      });
      // The file stays in storage; its path is kept here so it can still be found.
      await audit('pro_receipt_sent_back', { reason: body.note, receipt_path: request.receipt_path });
      return adminJson(req, { ok: true, status: request.status });
    }

    if (body.action === 'approve') {
      if (body.offer) {
        const { error } = await supabase.rpc('claim_pro_offer', { p_request: body.id });
        if (error) return refuse(error, 'Could not use the offer, so nothing was saved');
      } else if (body.months || (body.offer === false && request.offer_paise)) {
        const { error } = await supabase
          .from('subscription_requests')
          .update({ months: body.months ?? request.months, offer_paise: null, offer_days: null })
          .eq('id', body.id).in('status', OPEN);
        if (error) return jsonError(500, 'Could not change the plan, so nothing was saved', error);
      }
      const { data: given, error } = await supabase.rpc('approve_subscription_request', {
        p_id: body.id, p_actor: user.id, p_amount_paise: body.amount_paise ?? null, p_method: body.method,
        p_reference: body.reference || null, p_starts_at: body.starts_at ?? null, p_ends_at: body.ends_at ?? null,
        p_note: body.note || null,
      });
      if (error) return refuse(error, 'Could not give Pro, so nothing was saved');
      invalidateEntitlements(request.user_id);
      const until = new Date(given.ends_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' });
      await notifyUser({
        userId: request.user_id, type: 'reminder', title: 'You are on Influnet Pro',
        body: `${body.amount_paise ? 'We got your payment. ' : ''}Pro is on until ${until}.`, link: '/dashboard/billing',
        email: { category: 'payment', dedupeKey: `pro_approved:${body.id}` },
      });
      await audit('user_updated', { status: 'approved', amount_paise: body.amount_paise ?? null, payment_id: given.payment_id, ends_at: given.ends_at });
      return adminJson(req, { ok: true, status: 'approved' });
    }

    const status = body.action === 'decline' ? 'declined' : 'contacted';
    const { data: changed, error: updErr } = await supabase
      .from('subscription_requests')
      .update({ ...handled, status, admin_note: body.note || null })
      .eq('id', body.id).in('status', OPEN)
      .select('id');
    if (updErr) return jsonError(500, 'Could not update the request', updErr);
    if (!changed?.length) return jsonError(409, 'This request is already closed');
    await audit('user_updated', { status });
    return adminJson(req, { ok: true, status });
  } catch (error) {
    return jsonError(500, 'Could not update the request', error);
  }
}
