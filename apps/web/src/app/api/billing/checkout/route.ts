import { NextResponse } from 'next/server';
import { z } from 'zod';
import { withAuth, jsonError } from '@/lib/api';
import { enforceRateLimit } from '@/lib/rate-limit';
import { subscriptionsEnabled, resolveEntitlements } from '@/lib/entitlements';
import { isRazorpayConfigured } from '@/lib/payments/razorpay';
import { openProOrder } from '@/lib/payments/subscription';
import { serviceRoleClient } from '@/lib/supabase/service';

/**
 * Opens a Pro purchase. Returns the Razorpay order the browser checkout needs.
 *
 * Note what this route does NOT accept: an amount, a length, a currency, a plan
 * id, or a user id to use. Every one of those is decided on the server — price and
 * days by `pro_terms_for()`, the user from the session. A checkout route that takes
 * a price from the client is a price list, not a checkout.
 *
 * `shown` is what the screen said (`{ paise, days }`). It is only compared: when it
 * is not the price any more, the answer is 409 with `code: 'price_changed'` and
 * nothing is opened. Older apps do not send it.
 *
 * This route also never grants anything. Creating an order is not paying for
 * one; the tier changes only when the signed webhook confirms a real capture.
 */
const Body = z.object({ shown: z.object({ paise: z.number().int(), days: z.number().int() }).optional() });

export async function POST(req: Request) {
  try {
    const auth = await withAuth(req, { fresh: true });
    if (!auth.ok) return auth.res;
    const { supabase, user } = auth;

    // 404 rather than 402 or 503: when paid plans are switched off they do not
    // exist in this deployment, and an endpoint that says "payment required"
    // would be advertising a product nobody can buy.
    if (!subscriptionsEnabled()) {
      return jsonError(404, 'Not found');
    }

    if (!isRazorpayConfigured()) {
      return jsonError(503, 'Payments are not available right now. Please try again later.');
    }

    // Order creation costs a Razorpay API call each time, so it is worth a
    // limit of its own even though nothing is charged here.
    const limited = await enforceRateLimit(req, {
      bucket: 'billing:checkout', limit: 10, windowMs: 60_000, key: user.id,
    });
    if (limited) return limited;

    // Already Pro: creating another order would take a second ₹999 for a
    // period they are still inside. Renewal near expiry is a separate flow.
    const ent = await resolveEntitlements(supabase, user.id);

    // Businesses are not billed at all (migration 192). Refused ahead of the
    // already-Pro check below, which would otherwise answer a brand with
    // "You are already on Pro" — true of the reported tier, meaningless to
    // them, and it implies a plan they could later lose.
    if (!ent.billingApplies) {
      return NextResponse.json(
        { error: 'Influnet Pro is a creator plan. Your business account has no usage limits.' },
        { status: 403 },
      );
    }

    if (ent.tier === 'pro') {
      return NextResponse.json(
        { error: 'You are already on Pro.', tier: ent.tier, currentPeriodEnd: ent.currentPeriodEnd },
        { status: 409 },
      );
    }

    const body = Body.safeParse(await req.json().catch(() => ({})));
    if (!body.success) return jsonError(400, 'Validation failed');
    const admin = serviceRoleClient();
    if (!admin) return jsonError(503, 'Payments are not available right now. Please try again later.');

    const order = await openProOrder(admin, user.id, body.data.shown);
    if (!order.ok) {
      const { paise, currency, days } = order.terms;
      return NextResponse.json(
        { error: 'The price has changed. Please look at it again before you pay.', code: 'price_changed', paise, currency, days },
        { status: 409 },
      );
    }

    return NextResponse.json({
      orderId: order.orderId,
      amount: order.amount,
      currency: order.currency,
      days: order.days,
      keyId: order.keyId,
      // Echoed so the checkout dialog can show who it is for without a second
      // round trip. Nothing here is secret — the key id is the publishable one.
      prefillEmail: user.email ?? null,
    });
  } catch (error: any) {
    return jsonError(500, 'Could not start the upgrade. Please try again.', error);
  }
}
