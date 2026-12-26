import { NextResponse } from 'next/server';
import { z } from 'zod';
import { withAuth, jsonError } from '@/lib/api';
import { enforceRateLimit } from '@/lib/rate-limit';
import { serviceRoleClient } from '@/lib/supabase/service';
import { invalidateEntitlements, subscriptionsEnabled } from '@/lib/entitlements';
import {
  PlayApiError,
  acknowledgePlaySubscription,
  applyPlaySubscription,
  fetchPlaySubscription,
  googlePlayConfigured,
  mapPlayState,
  playProProductId,
} from '@/lib/payments/google-play';
import { logger } from '@/lib/logger';

/**
 * POST /api/billing/google-play/verify
 *   { purchaseToken, productId } → { ok, status, currentPeriodEnd, autoRenewing }
 *
 * Called by the Android app right after Google Play's purchase sheet succeeds,
 * and again on "Restore purchases". Nothing the phone says is trusted: the
 * token is read back from Google, and the purchase must carry this account's
 * id (the app passes it as obfuscatedAccountIdAndroid). Creator accounts only:
 * Pro does not apply to businesses (migration 192).
 */
const Body = z.object({
  purchaseToken: z.string().min(10).max(4096),
  productId: z.string().min(1).max(200),
});

export async function POST(req: Request) {
  try {
    const auth = await withAuth(req, { fresh: true });
    if (!auth.ok) return auth.res;
    const { user, role } = auth;

    const limited = await enforceRateLimit(req, {
      bucket: 'billing:play-verify',
      limit: 20,
      windowMs: 60_000,
      key: user.id,
    });
    if (limited) return limited;

    if (!subscriptionsEnabled()) return jsonError(409, 'Plans are not available yet');
    if (role !== 'influencer') return jsonError(403, 'Pro is for creator accounts');
    if (!googlePlayConfigured()) return jsonError(503, 'Google Play billing is not set up yet');

    const parsed = Body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return jsonError(400, 'purchaseToken and productId are required');
    const { purchaseToken, productId } = parsed.data;
    if (productId !== playProProductId()) return jsonError(400, 'Unknown product');

    const admin = serviceRoleClient();
    if (!admin) return jsonError(503, 'Billing is unavailable');

    let sub;
    try {
      sub = await fetchPlaySubscription(purchaseToken);
    } catch (err) {
      if (err instanceof PlayApiError && (err.status === 400 || err.status === 404 || err.status === 410)) {
        return jsonError(400, 'Google Play did not recognise this purchase');
      }
      throw err;
    }

    const state = mapPlayState(sub);
    if (state.productId && state.productId !== productId) {
      return jsonError(400, 'This purchase is for a different product');
    }
    // The purchase must have been made from this account. A purchase with no
    // account id is accepted only if this account already holds the token.
    if (state.accountId !== user.id) {
      const { data: mine } = await admin
        .from('subscriptions')
        .select('user_id')
        .eq('play_purchase_token', purchaseToken)
        .eq('user_id', user.id)
        .maybeSingle();
      if (!mine) return jsonError(403, 'This Google Play purchase was made from a different account');
    }

    if (!state.acknowledged && state.status === 'active') {
      try {
        await acknowledgePlaySubscription(productId, purchaseToken);
      } catch (err) {
        // Not fatal: the next verify or notification tries again, and Google
        // allows three days.
        logger.warn('google-play: acknowledge failed', { userId: user.id, err: String(err) });
      }
    }

    const applied = await applyPlaySubscription(admin, user.id, purchaseToken, sub);
    if (!applied.ok) return jsonError(applied.status, applied.message);
    invalidateEntitlements(user.id);

    return NextResponse.json({
      ok: true,
      status: applied.state.status,
      currentPeriodEnd: applied.state.currentPeriodEnd,
      autoRenewing: applied.state.autoRenewing,
    });
  } catch (error) {
    return jsonError(500, 'Could not confirm the Google Play purchase', error);
  }
}
