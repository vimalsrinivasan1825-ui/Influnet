import crypto from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { logger } from '@/lib/logger';

/**
 * Google Play Billing — Pro autopay on Android (migration 212).
 *
 * The phone opens Google Play's own purchase sheet (expo-iap). Google takes
 * the money with whatever the person has on Play (UPI, card, carrier billing,
 * gift card) and renews every month by itself. We never see a card.
 *
 * Trust comes only from Google's server API, never from the phone:
 *   - POST /api/billing/google-play/verify  the app sends the purchase token;
 *     we read the subscription from Google, check it was bought by this
 *     account (obfuscatedExternalAccountId = our user id), acknowledge it
 *     (unacknowledged purchases are refunded by Google after 3 days), and
 *     write the `subscriptions` row.
 *   - POST /api/payments/google-play/rtdn   Real-time developer notifications
 *     (Pub/Sub push): renewals, cancellations, holds, expiry. We re-read the
 *     subscription from Google and write the row again.
 *
 * Environment:
 *   GOOGLE_PLAY_PACKAGE_NAME           e.g. com.influnet.app
 *   GOOGLE_PLAY_PRO_PRODUCT_ID         the subscription's product id in Play Console
 *   GOOGLE_PLAY_SERVICE_ACCOUNT_JSON   service account key (raw JSON or base64),
 *                                      granted "View financial data" + "Manage
 *                                      orders and subscriptions" in Play Console
 *   GOOGLE_PLAY_RTDN_SECRET            shared secret in the Pub/Sub push URL
 */

const SCOPE = 'https://www.googleapis.com/auth/androidpublisher';
const API = 'https://androidpublisher.googleapis.com/androidpublisher/v3/applications';

interface ServiceAccount {
  client_email: string;
  private_key: string;
  token_uri?: string;
}

export function playPackageName(): string | null {
  return process.env.GOOGLE_PLAY_PACKAGE_NAME?.trim() || null;
}

export function playProProductId(): string | null {
  return process.env.GOOGLE_PLAY_PRO_PRODUCT_ID?.trim() || null;
}

function serviceAccount(): ServiceAccount | null {
  const raw = process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON?.trim();
  if (!raw) return null;
  try {
    const text = raw.startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8');
    const sa = JSON.parse(text) as ServiceAccount;
    if (!sa.client_email || !sa.private_key) return null;
    return sa;
  } catch {
    logger.error('google-play: GOOGLE_PLAY_SERVICE_ACCOUNT_JSON is not valid JSON or base64 JSON');
    return null;
  }
}

/** True when the server can verify Play purchases. */
export function googlePlayConfigured(): boolean {
  return !!(playPackageName() && playProProductId() && serviceAccount());
}

const b64url = (b: Buffer | string) =>
  Buffer.from(b).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');

let tokenCache: { token: string; exp: number } | null = null;

async function accessToken(): Promise<string> {
  if (tokenCache && tokenCache.exp > Date.now() + 60_000) return tokenCache.token;
  const sa = serviceAccount();
  if (!sa) throw new Error('Google Play is not configured');
  const aud = sa.token_uri || 'https://oauth2.googleapis.com/token';
  const iat = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = b64url(JSON.stringify({ iss: sa.client_email, scope: SCOPE, aud, iat, exp: iat + 3600 }));
  const signature = b64url(crypto.createSign('RSA-SHA256').update(`${header}.${claims}`).sign(sa.private_key));
  const res = await fetch(aud, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: `${header}.${claims}.${signature}`,
    }),
  });
  if (!res.ok) throw new Error(`Google token exchange failed (${res.status})`);
  const body = (await res.json()) as { access_token: string; expires_in: number };
  tokenCache = { token: body.access_token, exp: Date.now() + body.expires_in * 1000 };
  return body.access_token;
}

/** Subset of SubscriptionPurchaseV2 we use. */
export interface PlaySubscription {
  subscriptionState?: string;
  latestOrderId?: string;
  linkedPurchaseToken?: string;
  acknowledgementState?: string;
  testPurchase?: Record<string, unknown>;
  externalAccountIdentifiers?: { obfuscatedExternalAccountId?: string };
  lineItems?: Array<{
    productId?: string;
    expiryTime?: string;
    autoRenewingPlan?: { autoRenewEnabled?: boolean };
  }>;
}

export class PlayApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export async function fetchPlaySubscription(purchaseToken: string): Promise<PlaySubscription> {
  const pkg = playPackageName();
  if (!pkg) throw new Error('Google Play is not configured');
  const res = await fetch(
    `${API}/${encodeURIComponent(pkg)}/purchases/subscriptionsv2/tokens/${encodeURIComponent(purchaseToken)}`,
    { headers: { Authorization: `Bearer ${await accessToken()}` } },
  );
  if (!res.ok) {
    throw new PlayApiError(res.status, `Google Play lookup failed (${res.status})`);
  }
  return (await res.json()) as PlaySubscription;
}

export async function acknowledgePlaySubscription(productId: string, purchaseToken: string): Promise<void> {
  const pkg = playPackageName();
  if (!pkg) throw new Error('Google Play is not configured');
  const res = await fetch(
    `${API}/${encodeURIComponent(pkg)}/purchases/subscriptions/${encodeURIComponent(productId)}/tokens/${encodeURIComponent(purchaseToken)}:acknowledge`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${await accessToken()}`, 'Content-Type': 'application/json' },
      body: '{}',
    },
  );
  // 400 "already acknowledged" is fine; anything else is worth a retry later.
  if (!res.ok && res.status !== 400) {
    throw new PlayApiError(res.status, `Google Play acknowledge failed (${res.status})`);
  }
}

export interface PlayState {
  status: string;
  currentPeriodEnd: string | null;
  autoRenewing: boolean;
  cancelAtPeriodEnd: boolean;
  productId: string | null;
  orderId: string | null;
  accountId: string | null;
  acknowledged: boolean;
}

/**
 * Google's state in our `subscriptions.status` vocabulary, which current_tier()
 * already understands: `active` grants Pro until current_period_end; `pending`
 * and `halted` do not; `cancelled` is over.
 */
export function mapPlayState(sub: PlaySubscription): PlayState {
  const line = (sub.lineItems ?? [])[0] ?? {};
  const expiry = line.expiryTime ? new Date(line.expiryTime) : null;
  const notExpired = !!expiry && expiry.getTime() > Date.now();
  const autoRenew = line.autoRenewingPlan?.autoRenewEnabled === true;
  let status: string;
  switch (sub.subscriptionState) {
    case 'SUBSCRIPTION_STATE_ACTIVE':
    case 'SUBSCRIPTION_STATE_IN_GRACE_PERIOD':
      status = 'active';
      break;
    case 'SUBSCRIPTION_STATE_CANCELED':
      // Auto-renew switched off; still paid up until the expiry time.
      status = notExpired ? 'active' : 'cancelled';
      break;
    case 'SUBSCRIPTION_STATE_ON_HOLD':
    case 'SUBSCRIPTION_STATE_PAUSED':
      status = 'halted';
      break;
    case 'SUBSCRIPTION_STATE_PENDING':
      status = 'pending';
      break;
    default:
      // EXPIRED, PENDING_PURCHASE_CANCELED, or a state we have not seen.
      status = 'cancelled';
  }
  return {
    status,
    currentPeriodEnd: expiry ? expiry.toISOString() : null,
    autoRenewing: autoRenew,
    cancelAtPeriodEnd: !autoRenew,
    productId: line.productId ?? null,
    orderId: sub.latestOrderId ?? null,
    accountId: sub.externalAccountIdentifiers?.obfuscatedExternalAccountId ?? null,
    acknowledged: sub.acknowledgementState === 'ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED',
  };
}

export type ApplyResult =
  | { ok: true; state: PlayState }
  | { ok: false; status: number; message: string };

/**
 * Write a Play subscription onto `userId`'s row. Service-role client only.
 * Refuses a token already attached to a different account.
 */
export async function applyPlaySubscription(
  admin: SupabaseClient,
  userId: string,
  purchaseToken: string,
  sub: PlaySubscription,
): Promise<ApplyResult> {
  const state = mapPlayState(sub);

  const { data: owner } = await admin
    .from('subscriptions')
    .select('user_id')
    .eq('play_purchase_token', purchaseToken)
    .maybeSingle();
  if (owner && (owner as { user_id: string }).user_id !== userId) {
    return { ok: false, status: 409, message: 'This Google Play purchase belongs to another account' };
  }

  const { error } = await admin.from('subscriptions').upsert(
    {
      user_id: userId,
      tier: 'pro',
      status: state.status,
      provider: 'google_play',
      manual: false,
      starts_at: null,
      granted_by: null,
      grant_note: null,
      current_period_end: state.currentPeriodEnd,
      grace_until: null,
      cancel_at_period_end: state.cancelAtPeriodEnd,
      auto_renewing: state.autoRenewing,
      play_purchase_token: purchaseToken,
      play_product_id: state.productId,
      play_order_id: state.orderId,
      last_event_at: new Date().toISOString(),
    },
    { onConflict: 'user_id' },
  );
  if (error) {
    logger.error('google-play: could not write subscription', { userId, error: error.message });
    return { ok: false, status: 500, message: 'Could not save the subscription' };
  }
  return { ok: true, state };
}
