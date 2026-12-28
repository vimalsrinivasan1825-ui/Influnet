/**
 * Collecting the money for a Pro request by UPI or bank transfer (migration 236).
 *
 * The team sends a card with an amount; the creator pays on /pay/<token> and
 * adds the receipt; the team confirms the money arrived. Nothing here gives
 * Pro: only approve_subscription_request() does, called from the console.
 */
import { randomBytes } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { tellTeam } from '@/lib/tell-team';

export const RECEIPT_BUCKET = 'pro-receipts';
export const RECEIPT_TYPES = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf',
} as const;

/** pay: waiting for the creator. checking: waiting for us. */
export type ProPaymentStep = 'none' | 'pay' | 'checking' | 'done' | 'closed';

export interface PaymentState {
  status: string;
  payment_sent_at: string | null;
  receipt_at: string | null;
}

export function proPaymentStep(r: PaymentState): ProPaymentStep {
  if (r.status === 'approved') return 'done';
  if (r.status !== 'pending' && r.status !== 'contacted') return 'closed';
  if (r.receipt_at) return 'checking';
  return r.payment_sent_at ? 'pay' : 'none';
}

const TOKEN = /^[A-Za-z0-9_-]{32}$/;
export const newPayToken = () => randomBytes(24).toString('base64url');
export const isPayToken = (t: string) => TOKEN.test(t);
export const payPath = (token: string) => `/pay/${token}`;

/** name@bank. The part after @ has no dot, which is what tells it from an email. */
export const UPI_ID = /^[a-zA-Z0-9._-]{2,100}@[a-zA-Z][a-zA-Z0-9]{1,30}$/;

export const rupeesText = (paise: number) => `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
export const monthsText = (n: number) => (n === 12 ? '1 year' : `${n} month${n === 1 ? '' : 's'}`);

/** Opens any UPI app with everything filled in; the QR code holds the same text. */
export function upiLink(p: { upiId: string; payeeName: string; amountPaise: number; note: string }): string {
  // Several UPI apps read an encoded @ in the ID as part of the name, so it stays plain.
  const id = p.upiId.split('@').map(encodeURIComponent).join('@');
  const rest = [
    ['pn', p.payeeName], ['am', (p.amountPaise / 100).toFixed(2)], ['cu', 'INR'], ['tn', p.note],
  ].map(([k, v]) => `${k}=${encodeURIComponent(v)}`);
  return `upi://pay?pa=${id}&${rest.join('&')}`;
}

export interface PaymentDetails {
  upi_id: string | null;
  payee_name: string | null;
  bank_details: string | null;
}

export async function loadPaymentDetails(admin: SupabaseClient): Promise<PaymentDetails> {
  const { data, error } = await admin
    .from('pro_payment_details').select('upi_id, payee_name, bank_details').maybeSingle();
  if (error) throw error;
  return (data as PaymentDetails | null) ?? { upi_id: null, payee_name: null, bank_details: null };
}

/** Tells whoever looks after Pro subscriptions. */
export const tellProTeam = (title: string, body: string) => tellTeam('subscribers', title, body);
