/**
 * `now` on each project: the few facts its stage cannot say, which
 * projectMoment() in packages/core needs to name the one thing to do. Is this
 * step paid, is a payment waiting to be confirmed, has the draft arrived, did the
 * brand ask for a change.
 *
 * Read with the caller's own client, so row security decides what they see. A
 * failed read leaves that fact at its quiet default; nothing here opens a gate.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { flowOf, isPaymentStageKey, type ProjectNow } from '@influnet/core';
import { isRazorpayConfigured } from '@/lib/payments/razorpay';

interface Row {
  id: number;
  status: string;
  current_stage: string;
  flow_key?: string | null;
  is_barter?: boolean | null;
  owner_user_id: string | null;
  counterparty_user_id: string | null;
}

const PLAN = ['content_planning', 'content_confirmation'];
/** The stages an answer can sit under, for the stage a project is on. */
const answerStages = (stage: string) =>
  PLAN.includes(stage) ? PLAN : ['revisions', 'quick_delivery'].includes(stage) ? [stage] : [];

export async function withProjectNow<T extends Row>(supabase: SupabaseClient, rows: T[]): Promise<(T & { now: ProjectNow | null })[]> {
  const live = rows.filter((r) => r.status === 'active' && flowOf(r).stages.includes(r.current_stage));
  const paying = live.filter((r) => isPaymentStageKey(r.current_stage)).map((r) => r.id);
  const reviewing = live.filter((r) => r.current_stage === 'sent_for_review').map((r) => r.id);
  const answering = live.filter((r) => answerStages(r.current_stage).length > 0).map((r) => r.id);
  const none = Promise.resolve({ data: [] as any[] });

  const [items, claims, entries, terms] = await Promise.all([
    paying.length + reviewing.length
      ? supabase.from('project_stage_items').select('project_id, stage_key, is_gate, is_required, done_at')
          .in('project_id', [...paying, ...reviewing])
          .in('stage_key', ['advance_payment', 'final_payment', 'quick_payment', 'sent_for_review'])
      : none,
    paying.length
      ? supabase.from('project_payment_claims').select('id, project_id, stage_key, amount, method, status, reject_reason')
          .in('project_id', paying).order('created_at', { ascending: false })
      : none,
    answering.length
      ? supabase.from('project_stage_entries').select('project_id, stage_key, author_user_id, body, link_url, kind, created_at')
          .in('project_id', answering).in('kind', ['submission', 'change'])
          .in('stage_key', [...PLAN, 'revisions', 'quick_delivery']).order('created_at', { ascending: false })
      : none,
    live.length
      ? supabase.from('project_change_requests').select('id, project_id, proposed_by')
          .in('project_id', live.map((r) => r.id)).eq('status', 'pending').order('created_at', { ascending: false })
      : none,
  ]);
  const of = (res: { data: any[] | null }, id: number) => (res.data ?? []).filter((x) => Number(x.project_id) === Number(id));

  return rows.map((r) => {
    if (!live.includes(r)) return { ...r, now: null };
    const stage = r.current_stage;
    const here = of(items, r.id).filter((i) => i.stage_key === stage);
    const claim = of(claims, r.id).find((c) => c.stage_key === stage);
    // Newest first. A change stands until the creator hands in a new version.
    const last = of(entries, r.id).find((e) => answerStages(stage).includes(e.stage_key));
    const change = of(terms, r.id)[0];
    const draft = here.filter((i) => i.is_required);
    return {
      ...r,
      now: {
        paid: here.some((i) => i.is_gate && i.done_at),
        pay_by_hand: isPaymentStageKey(stage) && (!isRazorpayConfigured() || (stage === 'quick_payment' && !!r.is_barter)),
        claim: claim && (claim.status === 'pending' || claim.status === 'rejected')
          ? { id: claim.id, status: claim.status, method: claim.method, amount: claim.amount / 100, reason: claim.reject_reason }
          : null,
        // No rows means the checklist was never read, so nobody ticked it either.
        draft_sent: stage !== 'sent_for_review' || (draft.length > 0 && draft.every((i) => i.done_at)),
        fix: last && last.kind === 'change' && last.author_user_id === r.owner_user_id
          ? { body: last.body || last.link_url, at: last.created_at }
          : null,
        terms_change: change ? { id: change.id, by: change.proposed_by } : null,
      },
    };
  });
}
