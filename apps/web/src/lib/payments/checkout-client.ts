'use client';

/**
 * Open Razorpay for a project's payment step. The amount and the order come
 * from the server, and nothing here settles anything: the signed webhook, or
 * the server's own read of the order, opens the step.
 */
import { apiFetch } from '@/lib/api-client';

declare global {
  interface Window {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    Razorpay?: any;
  }
}

function loadScript(): Promise<boolean> {
  return new Promise((resolve) => {
    if (window.Razorpay) return resolve(true);
    const s = document.createElement('script');
    s.src = 'https://checkout.razorpay.com/v1/checkout.js';
    s.onload = () => resolve(true);
    s.onerror = () => resolve(false);
    document.body.appendChild(s);
  });
}

const WHAT: Record<string, string> = { advance_payment: 'Advance', final_payment: 'Final payment', quick_payment: 'Project payment' };

/** Resolves to what went wrong, or null once the checkout is open. */
export async function openProjectCheckout({ projectId, stageKey, onPaid, onFailed }: {
  projectId: string;
  stageKey: string;
  onPaid: () => void;
  onFailed: (message: string) => void;
}): Promise<string | null> {
  if (!(await loadScript()) || !window.Razorpay) return 'Could not load the secure checkout. Check your connection and try again.';
  const res = await apiFetch<{ order_id: string; amount: number; currency: string; key_id: string }>(
    `/api/projects/${projectId}/payments`, { method: 'POST', body: JSON.stringify({ stage_key: stageKey }) },
  );
  if (!res.ok || !res.data) return res.error || 'Could not start the payment.';
  const rzp = new window.Razorpay({
    key: res.data.key_id,
    order_id: res.data.order_id,
    amount: res.data.amount,
    currency: res.data.currency,
    name: 'Influnet',
    description: WHAT[stageKey] ?? 'Project payment',
    handler: onPaid,
    theme: { color: '#d92d7f' },
  });
  rzp.on('payment.failed', (r: { error?: { description?: string } }) => onFailed(r?.error?.description || 'The payment did not go through. Please try again.'));
  rzp.open();
  return null;
}
