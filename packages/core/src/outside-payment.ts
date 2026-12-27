/**
 * A payment made outside Razorpay (migration 230). The brand says how it paid
 * and adds a screenshot; the step opens only when the creator confirms.
 */
export const PAYMENT_STAGE_KEYS = ['advance_payment', 'final_payment', 'quick_payment'] as const;
export type PaymentStageKey = (typeof PAYMENT_STAGE_KEYS)[number];
export const isPaymentStageKey = (key: string): key is PaymentStageKey =>
  (PAYMENT_STAGE_KEYS as readonly string[]).includes(key);

export const OUTSIDE_PAYMENT_METHODS = [
  { key: 'upi', label: 'UPI' },
  { key: 'bank_transfer', label: 'Bank transfer' },
  { key: 'card', label: 'Card' },
  { key: 'cash', label: 'Cash' },
  { key: 'other', label: 'Other' },
] as const;
export type OutsidePaymentMethod = (typeof OUTSIDE_PAYMENT_METHODS)[number]['key'];

/** "by UPI", "in cash": how it reads after "paid ₹5,000". */
export function outsidePaymentWay(method: string): string {
  if (method === 'cash') return 'in cash';
  if (method === 'other') return 'another way';
  const label = OUTSIDE_PAYMENT_METHODS.find((m) => m.key === method)?.label;
  return label ? `by ${label === 'UPI' ? label : label.toLowerCase()}` : 'another way';
}

/** One row of `claims` in GET /api/projects/[id]/payments, newest first. */
export interface OutsidePaymentClaim {
  id: string;
  stage_key: PaymentStageKey;
  /** Rupees. */
  amount: number;
  method: OutsidePaymentMethod;
  reference: string | null;
  status: 'pending' | 'confirmed' | 'rejected' | 'withdrawn' | 'superseded';
  reject_reason: string | null;
  created_at: string;
  answered_at: string | null;
  /** Opens for an hour. Null when no screenshot was sent. */
  proof_url: string | null;
}

/** The latest claim for a stage, when it still matters: waiting, refused or confirmed. */
export function liveClaim(claims: OutsidePaymentClaim[] | null | undefined, stage: string): OutsidePaymentClaim | null {
  const latest = (claims ?? []).find((c) => c.stage_key === stage);
  return latest && latest.status !== 'withdrawn' && latest.status !== 'superseded' ? latest : null;
}

/**
 * What a payment step costs, in rupees, from the agreed terms. The advance is
 * the agreed advance (or everything, if none was set), the final payment is the
 * rest, and a quick project pays once. claim_outside_payment() repeats this in SQL.
 */
export function paymentDue(
  stage: string,
  terms: { budget?: number | string | null; advance_amount?: number | string | null },
): number | null {
  if (terms.budget == null || terms.budget === '') return null;
  const budget = Number(terms.budget);
  const advance = terms.advance_amount != null && terms.advance_amount !== '' ? Number(terms.advance_amount) : budget;
  const due = stage === 'quick_payment' ? budget : stage === 'advance_payment' ? advance : budget - advance;
  return Number.isFinite(due) && due > 0 ? due : null;
}
