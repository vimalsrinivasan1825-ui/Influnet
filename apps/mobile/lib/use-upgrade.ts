/**
 * The Pro upgrade flow for mobile.
 *
 * There is no React Native Razorpay SDK in this app (same reason project
 * payments deep-link out — see projects/[id]/stage/[stage].tsx). So the flow
 * is: mint the order with an authenticated call, hand its non-secret fields to
 * the web `/checkout/pro` host page, open that in an in-app browser session,
 * and let the deep-link redirect at the end return control here.
 *
 * Nothing is granted client-side. A `paid` return only means the Razorpay
 * sheet reported success; the tier flips when the signed webhook confirms the
 * capture. So on a `paid` return we poll `refresh()` a few times to catch the
 * webhook, and tell the caller it may take a moment either way.
 */
import { useCallback, useState } from 'react';
import { Platform } from 'react-native';
import { endpoints } from './api';
import { takeProPayment, type CheckoutOrder } from './pro-checkout';
import { logger } from './logger';
import { useEntitlementsStore } from './use-entitlements';

export type UpgradeOutcome =
  | { status: 'paid' }
  | { status: 'cancelled' }
  | { status: 'failed'; message: string }
  | { status: 'unavailable'; message: string }
  | { status: 'already_pro' }
  /** The offer ended while they were looking. The new price is on screen now. */
  | { status: 'price_changed'; message: string };

async function pollForPro(attempts = 6, delayMs = 2500): Promise<void> {
  const { load } = useEntitlementsStore.getState();
  for (let i = 0; i < attempts; i++) {
    await load({ force: true });
    if (useEntitlementsStore.getState().entitlements?.tier === 'pro') return;
    await new Promise((r) => setTimeout(r, delayMs));
  }
}

// Set only on the `production` EAS profile — the one submitted to the App
// Store and Play Store. Apple 3.1.1 and Google's Payments policy require
// in-app purchases of subscriptions to go through IAP/Play Billing, not an
// outside checkout, so store builds must not offer this path at all. Pro
// bought on the web still applies here: entitlements always come from
// /api/billing/entitlements, never from this flow.
export const HIDE_PRO_PURCHASE = process.env.EXPO_PUBLIC_HIDE_PRO_PURCHASE === '1';

/**
 * No price and no offer on the Plan screen: the App Store app only. The owner chose on
 * 2026-12-31 to show them in the Play Store app, and not to risk it with Apple.
 */
export const HIDE_PRO_PRICE = HIDE_PRO_PURCHASE && Platform.OS === 'ios';

export function useUpgrade() {
  const [busy, setBusy] = useState(false);

  const upgrade = useCallback(async (shown: { paise: number; days: number }): Promise<UpgradeOutcome> => {
    if (HIDE_PRO_PURCHASE) {
      return { status: 'unavailable', message: 'Plan changes are not available in the app.' };
    }
    if (busy) return { status: 'cancelled' };
    setBusy(true);
    try {
      const res = await endpoints.startProCheckout<CheckoutOrder>({ shown });

      if (res.status === 409 && (res.payload as { code?: string } | null)?.code === 'price_changed') {
        await useEntitlementsStore.getState().load({ force: true });
        return { status: 'price_changed', message: res.error ?? 'The price has changed. Please look at it again before you pay.' };
      }
      if (res.status === 409) return { status: 'already_pro' };
      if (res.status === 404) {
        return { status: 'unavailable', message: 'Pro is not available in this app yet.' };
      }
      if (!res.ok || !res.data) {
        return {
          status: 'unavailable',
          message: res.error ?? 'Could not start the upgrade. Please try again.',
        };
      }
      if (!res.data.keyId) {
        return { status: 'unavailable', message: 'Payments are not configured right now.' };
      }

      const out = await takeProPayment(res.data);
      if (out.status === 'paid') await pollForPro();
      return out;
    } catch (err) {
      logger.warn('[upgrade] flow threw', { err });
      return { status: 'unavailable', message: 'Something went wrong. Please try again.' };
    } finally {
      setBusy(false);
    }
  }, [busy]);

  return { upgrade, busy };
}
