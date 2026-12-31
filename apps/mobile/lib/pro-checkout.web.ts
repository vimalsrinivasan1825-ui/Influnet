/** Take the money for Pro, over the page. */
import { periodLength } from '@influnet/core';
import { openRazorpay } from '@/web/razorpay';
import type { CheckoutOrder, CheckoutOutcome } from './pro-checkout';

export type { CheckoutOrder, CheckoutOutcome };

export async function takeProPayment(order: CheckoutOrder): Promise<CheckoutOutcome> {
  const out = await openRazorpay({
    key: order.keyId,
    order_id: order.orderId,
    amount: order.amount,
    currency: order.currency,
    name: 'Influnet Pro',
    description: `Influnet Pro, ${periodLength(order.days ?? 30)}`,
    prefill: order.prefillEmail ? { email: order.prefillEmail } : undefined,
    theme: { color: '#E0A526' },
  });
  return out.status === 'closed' ? { status: 'cancelled' } : out;
}
