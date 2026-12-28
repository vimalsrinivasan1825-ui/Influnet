/** Pay for a project step without leaving the page. The amount and the order come from the server. */
import { endpoints } from './api';
import { openRazorpay } from '@/web/razorpay';

const WHAT: Record<string, string> = { advance_payment: 'Advance', final_payment: 'Final payment', quick_payment: 'Project payment' };

/** Resolves to what went wrong, or null. The caller reads the project again, which settles a payment. */
export async function payForProject(projectId: string, stageKey: string): Promise<string | null> {
  const res = await endpoints.createProjectPayment<{ order_id: string; amount: number; currency: string; key_id: string }>(projectId, { stage_key: stageKey });
  if (!res.ok || !res.data) return res.error || 'Could not start the payment.';
  const out = await openRazorpay({
    key: res.data.key_id,
    order_id: res.data.order_id,
    amount: res.data.amount,
    currency: res.data.currency,
    name: 'Influnet',
    description: WHAT[stageKey] ?? 'Project payment',
    theme: { color: '#d92d7f' },
  });
  return out.status === 'failed' ? out.message : null;
}
