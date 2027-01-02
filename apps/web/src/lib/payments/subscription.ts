/**
 * Pro subscription purchase — server-only.
 *
 * ── Why Orders and not the Subscriptions API (for now) ────────────────────
 * Razorpay's Subscriptions API is the right long-term rail for India: UPI
 * AutoPay and e-mandate handle RBI's pre-debit notification rules, and a
 * mandate charges up to ₹15,000 a cycle without re-authentication, which
 * covers ₹999 many times over. It also needs a Plan created in the dashboard
 * and a mandate registration flow, neither of which can be exercised from the
 * sandbox without that dashboard setup.
 *
 * So this ships on Orders: one payment buys a fixed period of Pro, paid again
 * when it runs out. It is testable end-to-end in test mode today, and the schema was
 * written to accept either — `razorpay_subscription_id` is nullable and
 * `current_period_end` means the same thing under both models. Moving to real
 * recurring billing later changes which events arrive, not what a tier is.
 *
 * ── The one rule ──────────────────────────────────────────────────────────
 * The amount AND the length come from `pro_terms_for()` on the SERVER (migration
 * 280): the year offer while it is open to this person, the normal price
 * otherwise. Both are written on the order when it is opened, and what a payment
 * gives is read back from there. Neither is ever taken from the request. A client that
 * could name its own price is not a paywall — this is the same discipline the
 * project payment gates already use.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { createRazorpayOrder, razorpayPublicKeyId } from './razorpay';
import { logger } from '@/lib/logger';

/**
 * Marks an order as buying Pro rather than paying for a project. Both kinds of
 * payment arrive on the SAME webhook endpoint, and this is what tells them
 * apart — see handleSubscriptionEvent below.
 */
export const PRO_ORDER_PURPOSE = 'pro_subscription';

/** What an order gives when it was opened before lengths were written down. Fixed
 *  days, not calendar months, so the expiry is arithmetic rather than a timezone
 *  argument about what "a month after the 31st" means. */
export const PRO_PERIOD_DAYS = 30;

/**
 * How long Pro survives after the period ends without a renewal.
 *
 * Mandate debits fail often in India — an expired card, a paused UPI mandate,
 * insufficient balance at 3am. Cutting a brand off from a campaign already in
 * flight the hour a retry fails costs us far more than a few days of unpaid
 * access costs. Applies on renewal failure, not on a deliberate cancellation.
 */
export const GRACE_DAYS = 5;

/** What one payment costs this person now, and the days of Pro it gives. */
export interface ProTerms {
  /** GST included (migration 307). */
  paise: number;
  gst_paise: number;
  currency: string;
  days: number;
  /** True at the special price, which only so many customers can get. */
  offer: boolean;
}

/** `order_id` is an order they opened a moment ago and have not paid. */
export async function readProTerms(admin: SupabaseClient, userId: string): Promise<ProTerms & { order_id: string | null; normal_paise: number; normal_gst_paise: number }> {
  const { data, error } = await (admin.rpc as any)('pro_terms_for', { p_user: userId });
  // No safe default exists: guessing low undercharges, guessing high
  // overcharges a real card. Refuse instead.
  if (error || !data?.paise || !data?.days) throw new Error(`Could not read subscription pricing: ${error?.message ?? 'no price'}`);
  return data;
}

export type OpenedProOrder =
  | { ok: true; orderId: string; amount: number; currency: string; days: number; keyId: string | null }
  /** The price moved since the screen was drawn. Nothing was opened. */
  | { ok: false; terms: ProTerms };

/**
 * Opens the Razorpay order that the checkout shows. Service-role client only.
 *
 * `userId` must come from the session: it goes into the notes, which is how the
 * webhook knows who paid. `shown` is what the person was looking at when they
 * pressed the button. It is only compared, never used: if the offer ended in the
 * meantime they are told, instead of being charged for something else.
 */
export async function openProOrder(
  admin: SupabaseClient,
  userId: string,
  shown?: { paise: number; days: number } | null,
): Promise<OpenedProOrder> {
  // Twice: somebody else can take the last place between reading and taking it.
  for (let attempt = 0; attempt < 2; attempt++) {
    const { order_id, ...terms } = await readProTerms(admin, userId);
    if (shown && (shown.paise !== terms.paise || shown.days !== terms.days)) return { ok: false, terms };

    const open = { ok: true as const, amount: terms.paise, currency: terms.currency, days: terms.days, keyId: razorpayPublicKeyId() };
    // Pay the order they already have: a second one could be paid as well.
    if (order_id) return { ...open, orderId: order_id };

    const order = await createRazorpayOrder({
      amount: terms.paise,
      currency: terms.currency,
      // Razorpay caps receipts at 40 characters.
      receipt: `pro_${userId.slice(0, 8)}_${Date.now().toString(36)}`,
      notes: {
        purpose: PRO_ORDER_PURPOSE,
        user_id: userId,
        price_paise: String(terms.paise),
        gst_paise: String(terms.gst_paise),
        period_days: String(terms.days),
        offer: terms.offer ? '1' : '0',
      },
    });

    // Takes the place in the offer, and is the reporting ledger (migration 155).
    const { error } = await (admin.rpc as any)('record_pro_order', {
      p_order_id: order.id,
      p_user_id: userId,
      p_amount: terms.paise,
      p_currency: terms.currency,
      p_period_days: terms.days,
      p_offer: terms.offer,
    });
    if (error) {
      // At the normal price a missing ledger row must not stop a sale. The offer
      // is different: without the row nobody would count this customer.
      if (terms.offer && attempt === 0 && error.message?.includes('offer_over')) continue;
      if (terms.offer) throw new Error(`Could not take a place in the offer: ${error.message}`);
      logger.warn('pro order not written down', { orderId: order.id, err: error.message });
    }
    logger.info('pro subscription order created', { userId, orderId: order.id, amount: terms.paise, days: terms.days, offer: terms.offer });
    return { ...open, orderId: order.id };
  }
  throw new Error('The offer kept changing');
}

// ── Webhook side ─────────────────────────────────────────────────────────────

interface RazorpayEventShape {
  id?: string;
  event?: string;
  created_at?: number;
  payload?: {
    payment?: { entity?: Record<string, any> };
    order?: { entity?: Record<string, any> };
    subscription?: { entity?: Record<string, any> };
  };
}

/** Does this signature-verified event concern a Pro purchase? */
export function isSubscriptionEvent(event: RazorpayEventShape): boolean {
  const notes =
    event?.payload?.payment?.entity?.notes ??
    event?.payload?.order?.entity?.notes ??
    event?.payload?.subscription?.entity?.notes;
  return notes?.purpose === PRO_ORDER_PURPOSE;
}

export interface SubscriptionEventResult {
  handled: boolean;
  reason?: string;
  userId?: string;
}

/**
 * Applies a Pro payment. Call ONLY with an event whose signature has already
 * been verified, and ONLY with a service-role client.
 *
 * Everything that makes this safe against replay, out-of-order delivery and a
 * forged amount lives in `apply_billing_event()` (migration 115) or here:
 *
 *   • replay        — the provider event id is the primary key of billing_events
 *   • out-of-order  — events older than the row's last_event_at are dropped
 *   • wrong amount  — the captured amount is compared to the price on the order
 *   • wrong length  — the days come from the order too, never from the payment's
 *                     notes, which the browser checkout can write
 *   • wrong user    — the user id comes from order notes we wrote ourselves
 */
export async function handleSubscriptionEvent(
  admin: SupabaseClient,
  event: RazorpayEventShape,
): Promise<SubscriptionEventResult> {
  const type = event.event ?? '';
  const payment = event.payload?.payment?.entity;
  const order = event.payload?.order?.entity;
  const notes = payment?.notes ?? order?.notes ?? {};
  const userId: string | undefined = notes.user_id;

  // Razorpay sends `created_at` as unix seconds. A missing one is treated as
  // "now" rather than as epoch zero — epoch zero would make every event look
  // stale and silently stop applying anything.
  const eventAt = event.created_at
    ? new Date(event.created_at * 1000).toISOString()
    : new Date().toISOString();

  // The event id is the idempotency key. Without one there is nothing to
  // deduplicate on, and Razorpay retries until it gets a 2xx — so a missing id
  // would mean applying the same payment repeatedly.
  const eventId = event.id ?? `${type}:${payment?.id ?? order?.id ?? 'unknown'}`;

  const captured = type === 'payment.captured' || type === 'order.paid';
  const failed = type === 'payment.failed';

  if (!captured && !failed) {
    return { handled: false, reason: `ignored:${type}` };
  }

  const orderId: string | null = payment?.order_id ?? order?.id ?? null;
  const paid = Number(payment?.amount ?? order?.amount_paid ?? 0);
  const bought = await readBought(admin, orderId, order?.notes);
  // The price may have changed since: what counts is what this order was opened at.
  const underpaid = captured && bought.paise != null && paid > 0 && paid < bought.paise;

  // Reporting ledger (migration 155). Independent of the grant below and
  // idempotent: a replayed event re-settles the same order to the same state.
  await settleProOrder(admin, {
    orderId,
    userId: userId ?? null,
    // Too little is not a sale. Calling it paid would also write the smaller
    // amount on the order, and Razorpay's second event would then look right.
    status: captured && !underpaid ? 'paid' : 'failed',
    paymentId: payment?.id ?? null,
    amount: paid || null,
    currency: (payment?.currency ?? order?.currency ?? null) as string | null,
    reason: underpaid ? `Paid ${paid} paise of ${bought.paise}`
      : (payment?.error_description ?? payment?.error_reason ?? null) as string | null,
    days: bought.days,
    offer: bought.offer,
  });

  if (!userId) {
    // Recorded for forensics but not applied — apply_billing_event stores the
    // payload with a null user so the payment is not simply lost.
    await callApply(admin, { eventId, userId: null, kind: type, payload: event, eventAt });
    return { handled: false, reason: 'no-user-in-notes' };
  }

  if (failed) {
    // A failed charge does not revoke access immediately. It moves the row to
    // `halted` with a grace window; only the window expiring drops the tier,
    // and current_tier() is what decides that.
    const graceUntil = new Date(Date.now() + GRACE_DAYS * 86_400_000).toISOString();
    await callApply(admin, {
      eventId, userId, kind: type, payload: event, eventAt,
      status: 'halted', tier: 'pro', graceUntil,
    });
    return { handled: true, userId };
  }

  if (underpaid) {
    logger.error('pro payment captured for less than the order — not granting', {
      userId, paid, expected: bought.paise, eventId,
    });
    await callApply(admin, { eventId, userId, kind: `${type}:underpaid`, payload: event, eventAt });
    return { handled: false, reason: 'underpaid', userId };
  }

  const periodEnd = new Date(Date.now() + bought.days * 86_400_000).toISOString();

  const applied = await callApply(admin, {
    eventId, userId, kind: type, payload: event, eventAt,
    status: 'active', tier: 'pro', periodEnd,
    subscriptionId: payment?.subscription_id ?? null,
    customerId: payment?.customer_id ?? null,
  });

  // Report what the DATABASE decided, not what we asked it to do. The guards
  // that matter (duplicate event, stale event) live in apply_billing_event, so
  // returning `applied` unconditionally does not grant anything twice — but it
  // does make the webhook response and the logs claim a grant happened when it
  // did not, which is exactly the signal you need when reconciling a payment
  // someone says they made.
  if (!applied.ok) {
    return { handled: false, reason: applied.reason, userId };
  }

  logger.info('pro subscription activated', { userId, until: periodEnd });
  return { handled: true, userId };
}

async function settleProOrder(
  admin: SupabaseClient,
  a: {
    orderId: string | null;
    userId: string | null;
    status: 'paid' | 'failed';
    paymentId: string | null;
    amount: number | null;
    currency: string | null;
    reason: string | null;
    days: number;
    offer: boolean;
  },
): Promise<void> {
  if (!a.orderId) return;
  const { error } = await (admin.rpc as any)('settle_pro_order', {
    p_order_id: a.orderId,
    p_user_id: a.userId,
    p_status: a.status,
    p_payment_id: a.paymentId,
    p_amount: a.amount,
    p_currency: a.currency ? a.currency.toUpperCase() : null,
    p_reason: a.reason,
    p_period_days: a.days,
    p_offer: a.offer,
  });
  // Reporting only — a failure here must never affect the grant.
  if (error) logger.warn('settle_pro_order failed', { orderId: a.orderId, err: error.message });
}

/**
 * What this order was sold as. Our own row first; if it was never written, the
 * notes on Razorpay's order, which only this server can set. Without either it is
 * an ordinary order at today's normal price.
 */
async function readBought(
  admin: SupabaseClient,
  orderId: string | null,
  orderNotes: Record<string, any> | undefined,
): Promise<{ paise: number | null; days: number; offer: boolean }> {
  if (orderId) {
    const { data, error } = await admin
      .from('pro_orders').select('amount_paise, period_days, offer').eq('razorpay_order_id', orderId).maybeSingle();
    if (error) logger.error('could not read the pro order', { orderId, err: error.message });
    if (data?.amount_paise) return { paise: data.amount_paise, days: data.period_days ?? PRO_PERIOD_DAYS, offer: !!data.offer };
  }
  const paise = Number(orderNotes?.price_paise);
  const days = Number(orderNotes?.period_days);
  if (paise > 0 && days > 0) return { paise, days, offer: orderNotes?.offer === '1' };
  const { data } = await admin.from('billing_settings').select('pro_price_paise').maybeSingle();
  return { paise: (data?.pro_price_paise as number | undefined) ?? null, days: PRO_PERIOD_DAYS, offer: false };
}

async function callApply(
  admin: SupabaseClient,
  a: {
    eventId: string;
    userId: string | null;
    kind: string;
    payload: unknown;
    eventAt: string;
    status?: string;
    tier?: 'free' | 'pro';
    periodEnd?: string | null;
    graceUntil?: string | null;
    subscriptionId?: string | null;
    customerId?: string | null;
  },
): Promise<{ ok: boolean; reason?: string }> {
  const { data, error } = await (admin.rpc as any)('apply_billing_event', {
    p_event_id: a.eventId,
    p_user_id: a.userId,
    p_kind: a.kind,
    p_payload: a.payload,
    p_status: a.status ?? 'recorded',
    p_tier: a.tier ?? 'free',
    p_period_end: a.periodEnd ?? null,
    p_grace_until: a.graceUntil ?? null,
    p_cancel_at_period_end: false,
    p_subscription_id: a.subscriptionId ?? null,
    p_customer_id: a.customerId ?? null,
    p_event_at: a.eventAt,
  });
  if (error) {
    // Surfaced rather than thrown: the webhook must still return 200 so
    // Razorpay stops retrying an event we have already signature-verified and
    // can reconcile from billing_events by hand.
    logger.error('apply_billing_event failed', { eventId: a.eventId, userId: a.userId, err: error });
    return { ok: false, reason: 'apply_failed' };
  }

  // `applied: false` is a normal, expected outcome — a redelivered event or one
  // that arrived out of order. Not an error, but not a grant either.
  const ok = data?.applied === true;
  if (!ok) {
    logger.info('billing event not applied', {
      eventId: a.eventId, userId: a.userId, reason: data?.reason ?? 'unknown',
    });
  }
  return { ok, reason: data?.reason ?? 'not_applied' };
}
