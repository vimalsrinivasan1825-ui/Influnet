/**
 * Take the money for Pro. The app has no Razorpay of its own: the website's
 * /checkout/pro page takes the payment in an in-app browser and comes back here
 * through a deep link.
 */
import * as WebBrowser from 'expo-web-browser';
import * as Linking from 'expo-linking';
import { API_BASE_URL } from './supabase';

export interface CheckoutOrder {
  orderId: string;
  amount: number;
  currency: string;
  /** Days of Pro it buys. Missing from an older server. */
  days?: number;
  keyId: string | null;
  prefillEmail: string | null;
}
export type CheckoutOutcome = { status: 'paid' } | { status: 'cancelled' } | { status: 'failed'; message: string };

export async function takeProPayment(order: CheckoutOrder): Promise<CheckoutOutcome> {
  const returnUrl = Linking.createURL('billing-return');
  const q = new URLSearchParams({
    order: order.orderId,
    amount: String(order.amount),
    currency: order.currency,
    days: String(order.days ?? 30),
    key: order.keyId ?? '',
    return: returnUrl,
  });
  const result = await WebBrowser.openAuthSessionAsync(`${API_BASE_URL}/checkout/pro?${q.toString()}`, returnUrl);
  // dismissed / cancel / os-close — all "user backed out"
  if (result.type !== 'success' || !result.url) return { status: 'cancelled' };

  const parsed = Linking.parse(result.url);
  const status = String(parsed.queryParams?.status ?? '');
  if (status === 'paid') return { status: 'paid' };
  if (status === 'failed') {
    return { status: 'failed', message: String(parsed.queryParams?.reason ?? 'That payment did not go through.') };
  }
  return { status: 'cancelled' };
}
