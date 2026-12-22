/**
 * Google Play subscription (Android autopay, migration 212).
 *
 * Tapping "Subscribe with Google Play" opens Play's own purchase sheet; Google
 * takes the money with whatever the person uses on Play (UPI, card, carrier
 * billing, gift card) and renews every month by itself. The server is the
 * only judge of whether that worked: the purchase token goes to
 * /api/billing/google-play/verify, which reads it back from Google, checks it
 * was bought from this account, acknowledges it and switches Pro on.
 *
 * expo-iap is a native module. Binaries built before it was added do not
 * contain it, and an OTA update reaches those phones too, so it is loaded only
 * when the native side is present (`playBillingAvailable`); otherwise the
 * button is never shown and nothing is imported.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import { endpoints } from '@/lib/api';
import { supabase } from '@/lib/supabase';

type IapModule = typeof import('expo-iap');

const hasNative = Platform.OS === 'android' && requireOptionalNativeModule('ExpoIap') != null;
let iap: IapModule | null = null;
if (hasNative) {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    iap = require('expo-iap') as IapModule;
  } catch {
    iap = null;
  }
}

/** True on an Android build that contains Play Billing. */
export const playBillingAvailable = iap != null;

export type PlayOutcome =
  | { status: 'active'; currentPeriodEnd: string | null }
  | { status: 'pending' }
  | { status: 'cancelled' }
  | { status: 'failed'; message: string };

interface VerifyBody {
  ok: boolean;
  status: string;
  currentPeriodEnd: string | null;
}

async function verify(purchaseToken: string, productId: string): Promise<PlayOutcome> {
  const res = await endpoints.verifyPlayPurchase<VerifyBody>({ purchaseToken, productId });
  if (!res.ok || !res.data) return { status: 'failed', message: res.error || 'Could not confirm the purchase.' };
  if (res.data.status === 'active') return { status: 'active', currentPeriodEnd: res.data.currentPeriodEnd };
  if (res.data.status === 'pending') return { status: 'pending' };
  return { status: 'failed', message: 'Google Play has not confirmed this purchase yet.' };
}

/**
 * @param productId the Play subscription product (from entitlements.playProductId);
 *   null hides everything.
 */
export function usePlayBilling(productId: string | null | undefined) {
  const [ready, setReady] = useState(false);
  const [price, setPrice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const offerToken = useRef<string | null>(null);
  const settle = useRef<((o: PlayOutcome) => void) | null>(null);

  useEffect(() => {
    if (!iap || !productId) return;
    const lib = iap;
    let alive = true;

    const onPurchase = lib.purchaseUpdatedListener(async (purchase) => {
      if (purchase.productId !== productId || !purchase.purchaseToken) return;
      const outcome = await verify(purchase.purchaseToken, productId);
      if (outcome.status === 'active') {
        // The server acknowledged it already; this just clears the local queue.
        await lib.finishTransaction({ purchase, isConsumable: false }).catch(() => {});
      }
      settle.current?.(outcome);
      settle.current = null;
    });
    const onError = lib.purchaseErrorListener((error) => {
      const cancelled = String(error.code) === 'user-cancelled';
      settle.current?.(cancelled ? { status: 'cancelled' } : { status: 'failed', message: error.message || 'Purchase failed.' });
      settle.current = null;
    });

    (async () => {
      try {
        await lib.initConnection();
        const products = (await lib.fetchProducts({ skus: [productId], type: 'subs' })) as any[];
        const product = products?.find((p) => p.id === productId) ?? products?.[0];
        const offer = product?.subscriptionOffers?.[0];
        offerToken.current = offer?.offerTokenAndroid ?? offer?.offerToken ?? null;
        if (alive) {
          setPrice(offer?.displayPrice ?? product?.displayPrice ?? null);
          setReady(!!product);
        }
      } catch {
        if (alive) setReady(false);
      }
    })();

    return () => {
      alive = false;
      onPurchase.remove();
      onError.remove();
      void lib.endConnection().catch(() => {});
    };
  }, [productId]);

  /** Opens Google Play's purchase sheet. Resolves once the server has the answer. */
  const subscribe = useCallback(async (): Promise<PlayOutcome> => {
    if (!iap || !productId) return { status: 'failed', message: 'Google Play billing is not available on this build.' };
    const { data } = await supabase.auth.getSession();
    const userId = data.session?.user?.id;
    if (!userId) return { status: 'failed', message: 'Please sign in again.' };

    setBusy(true);
    try {
      const done = new Promise<PlayOutcome>((resolve) => {
        settle.current = resolve;
      });
      await iap.requestPurchase({
        type: 'subs',
        request: {
          google: {
            skus: [productId],
            // Ties the purchase to this account; the server refuses a token
            // bought from a different one.
            obfuscatedAccountId: userId,
            subscriptionOffers: offerToken.current ? [{ sku: productId, offerToken: offerToken.current }] : undefined,
          },
        },
      } as any);
      return await done;
    } catch (e: any) {
      settle.current = null;
      if (String(e?.code) === 'user-cancelled') return { status: 'cancelled' };
      return { status: 'failed', message: e?.message || 'Could not open Google Play.' };
    } finally {
      setBusy(false);
    }
  }, [productId]);

  /** Re-sends any Play subscription on this phone to the server (Restore purchases). */
  const restore = useCallback(async (): Promise<PlayOutcome | null> => {
    if (!iap || !productId) return null;
    setBusy(true);
    try {
      const purchases = (await iap.getAvailablePurchases()) as any[];
      const mine = purchases.find((p) => p.productId === productId && p.purchaseToken);
      if (!mine) return null;
      return await verify(mine.purchaseToken, productId);
    } catch (e: any) {
      return { status: 'failed', message: e?.message || 'Could not reach Google Play.' };
    } finally {
      setBusy(false);
    }
  }, [productId]);

  return { available: playBillingAvailable && !!productId, ready, price, busy, subscribe, restore };
}
