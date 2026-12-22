import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { jsonError } from '@/lib/api';
import { serviceRoleClient } from '@/lib/supabase/service';
import { invalidateEntitlements } from '@/lib/entitlements';
import {
  PlayApiError,
  acknowledgePlaySubscription,
  applyPlaySubscription,
  fetchPlaySubscription,
  googlePlayConfigured,
  mapPlayState,
  playPackageName,
} from '@/lib/payments/google-play';
import { captureException } from '@/lib/observability';
import { logger } from '@/lib/logger';

/**
 * POST /api/payments/google-play/rtdn?secret=<GOOGLE_PLAY_RTDN_SECRET>
 *
 * Google Play real-time developer notifications, delivered by a Pub/Sub push
 * subscription. The message says only "something changed for token X"; we
 * re-read the subscription from Google's API and write our row from that, so
 * a forged message can at worst make us look Google up again.
 *
 * Answers 200 for anything we choose to ignore (so Pub/Sub stops retrying),
 * 5xx only when a retry could help.
 */
function secretOk(given: string | null): boolean {
  const want = process.env.GOOGLE_PLAY_RTDN_SECRET?.trim();
  if (!want || !given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(want);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(req: Request) {
  if (!secretOk(new URL(req.url).searchParams.get('secret'))) {
    return jsonError(401, 'Unauthorized');
  }
  if (!googlePlayConfigured()) return jsonError(503, 'Google Play billing is not set up');

  let note: any;
  try {
    const body = (await req.json()) as { message?: { data?: string } };
    note = JSON.parse(Buffer.from(body.message?.data ?? '', 'base64').toString('utf8'));
  } catch {
    return NextResponse.json({ ok: true, ignored: 'unreadable' });
  }

  if (note?.packageName && note.packageName !== playPackageName()) {
    return NextResponse.json({ ok: true, ignored: 'other-package' });
  }
  const token: string | undefined = note?.subscriptionNotification?.purchaseToken;
  if (!token) return NextResponse.json({ ok: true, ignored: note?.testNotification ? 'test' : 'not-subscription' });

  const admin = serviceRoleClient();
  if (!admin) return jsonError(503, 'Billing is unavailable');

  try {
    const sub = await fetchPlaySubscription(token);
    const state = mapPlayState(sub);

    // Whose is it? The row that already holds this token, else the account id
    // the app stamped on the purchase, else the account holding the token this
    // one replaced (an upgrade or a resubscribe).
    let userId: string | null = null;
    const { data: byToken } = await admin
      .from('subscriptions').select('user_id').eq('play_purchase_token', token).maybeSingle();
    userId = (byToken as { user_id: string } | null)?.user_id ?? null;
    if (!userId && state.accountId && UUID_RE.test(state.accountId)) userId = state.accountId;
    if (!userId && sub.linkedPurchaseToken) {
      const { data: linked } = await admin
        .from('subscriptions').select('user_id').eq('play_purchase_token', sub.linkedPurchaseToken).maybeSingle();
      userId = (linked as { user_id: string } | null)?.user_id ?? null;
    }
    if (!userId) {
      logger.warn('google-play rtdn: no account for purchase', { type: note.subscriptionNotification?.notificationType });
      return NextResponse.json({ ok: true, ignored: 'unknown-account' });
    }

    const { data: profile } = await admin.from('profiles').select('id').eq('id', userId).maybeSingle();
    if (!profile) return NextResponse.json({ ok: true, ignored: 'account-gone' });

    if (!state.acknowledged && state.status === 'active' && state.productId) {
      await acknowledgePlaySubscription(state.productId, token).catch((err) =>
        logger.warn('google-play rtdn: acknowledge failed', { err: String(err) }),
      );
    }

    const applied = await applyPlaySubscription(admin, userId, token, sub);
    if (!applied.ok) {
      if (applied.status >= 500) return jsonError(500, applied.message);
      return NextResponse.json({ ok: true, ignored: applied.message });
    }
    invalidateEntitlements(userId);
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof PlayApiError && (error.status === 400 || error.status === 404 || error.status === 410)) {
      return NextResponse.json({ ok: true, ignored: 'token-unknown-to-google' });
    }
    captureException(error, { tags: { route: 'payments/google-play/rtdn' } });
    return jsonError(500, 'Could not process the notification', error);
  }
}
