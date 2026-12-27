/** "Change the deal": the form both clients show, and what it sends. */

export interface DealFields {
  title?: string | null;
  description?: string | null;
  deliverables?: string | null;
  budget?: number | string | null;
  advance_amount?: number | string | null;
  due_date?: string | null;
}

export type DealForm = Record<keyof DealFields, string>;

export const DEAL_LABELS: Record<string, string> = {
  title: 'Name', description: 'About it', deliverables: 'What gets made', budget: 'Total', advance_amount: 'Paid first', due_date: 'Due',
};

export interface DealChangeRequest {
  id: string;
  proposed_by: string;
  status: 'pending' | 'accepted' | 'rejected' | 'withdrawn';
  changes: Record<string, unknown>;
  before: Record<string, unknown> | null;
  review_note: string | null;
  created_at: string;
}

/** How a request that is no longer waiting ended. */
export const DEAL_ENDED: Record<string, string> = { accepted: 'Agreed', rejected: 'Said no', withdrawn: 'Taken back' };

export const dealFormOf = (p: DealFields): DealForm => ({
  title: p.title ?? '',
  description: p.description ?? '',
  deliverables: p.deliverables ?? '',
  budget: p.budget ? String(Number(p.budget)) : '',
  advance_amount: p.advance_amount ? String(Number(p.advance_amount)) : '',
  due_date: p.due_date?.slice(0, 10) ?? '',
});

/** What differs from the deal now, or why it cannot be sent. */
export function dealChanges(form: DealForm, p: DealFields, hasAdvance: boolean): { changes: Record<string, unknown> } | { problem: string } {
  const was = dealFormOf(p);
  const changes: Record<string, unknown> = {};
  for (const key of ['title', 'description', 'deliverables'] as const) {
    if (form[key].trim() !== was[key].trim()) changes[key] = form[key].trim();
  }
  if ('title' in changes && !changes.title) return { problem: 'Give the project a name.' };
  for (const key of ['budget', 'advance_amount'] as const) {
    if (form[key].trim() === was[key]) continue;
    const n = Number(form[key].replace(/[₹,\s]/g, ''));
    if (!(n > 0)) return { problem: key === 'budget' ? 'Enter the total amount.' : 'Enter how much is paid first.' };
    if (n !== Number(was[key])) changes[key] = n;
  }
  const total = Number(changes.budget ?? p.budget ?? 0);
  const first = Number(changes.advance_amount ?? p.advance_amount ?? 0);
  // With nothing left to pay at the end, the last step could never be closed.
  if (hasAdvance && ('budget' in changes || 'advance_amount' in changes) && first > 0 && first >= total) {
    return { problem: 'The first payment has to be less than the total.' };
  }
  if (form.due_date && form.due_date !== was.due_date) changes.due_date = form.due_date;
  return Object.keys(changes).length > 0 ? { changes } : { problem: 'Change something first.' };
}
