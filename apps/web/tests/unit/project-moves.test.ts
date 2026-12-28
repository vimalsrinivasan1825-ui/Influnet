import { describe, expect, it } from 'vitest';
import {
  AGREEMENT_TEMPLATES, agreementTerms, agreementYes, moveCheck, previewAct, projectMoment, readAgreements, slideLabel, writeAgreement,
  type MomentProject, type ProjectAct,
} from '@influnet/core';

const base = (stage: string, x: Partial<MomentProject> = {}): MomentProject => ({
  id: 1, title: 'Reel', status: 'active', current_stage: stage, flow_key: 'full', budget: 40000, advance_amount: 12000, due_date: '2027-01-14',
  deliverables: '1 reel', owner_user_id: 'b', counterparty_user_id: 'c', stage_progress: {}, ...x,
});
const title = (p: MomentProject, me: string) => projectMoment(p, me, 'Asha').title;

describe('previewAct shows the next step before the server answers', () => {
  it('approving the draft moves to the final OK, and that to the payment', () => {
    const next = previewAct(base('sent_for_review'), 'approve_draft', 'business');
    expect(next.current_stage).toBe('final_approval');
    const ok = previewAct({ ...next, stage_progress: { final_approval: { creator_signoff_at: 'x' } } }, 'approve_final', 'business');
    expect(title(ok, 'b')).toBe('Pay the ₹28,000 balance');
  });
  it('a lone yes waits for the other side; the second one moves on', () => {
    const one = previewAct(base('project_discussion'), 'agree', 'creator');
    expect(one.current_stage).toBe('project_discussion');
    expect(title(one, 'c')).toBe('Asha is checking the deal');
    expect(previewAct(one, 'agree', 'business').current_stage).toBe('advance_payment');
  });
  it('asking for a change keeps the words on the card', () => {
    const p = previewAct(base('sent_for_review'), 'ask_draft_change', 'business', { note: 'Softer music' });
    expect(p.current_stage).toBe('revisions');
    expect(projectMoment(p, 'b', 'Asha').note?.body).toBe('Softer music');
  });
  it('sending the plan again clears the change', () => {
    const p = base('content_confirmation', { now: { paid: false, pay_by_hand: false, claim: null, draft_sent: true, fix: { body: 'x', at: 'y' }, terms_change: null } });
    expect(title(previewAct(p, 'write_plan', 'creator'), 'c')).toBe('Asha is reading your plan');
  });
  it('the last confirmation finishes the project', () => {
    const p = base('final_payment', { counterparty_confirmed_complete: true });
    expect(previewAct(p, 'finish', 'business').status).toBe('completed');
    expect(previewAct(base('final_payment'), 'finish', 'business').status).toBe('active');
  });
  it('sending work back lands on the changes', () => {
    expect(previewAct(base('final_payment'), 'reopen_work', 'business', { note: 'Old reel' }).current_stage).toBe('revisions');
  });
  it('never changes the project it was given', () => {
    const p = base('project_discussion'); const before = JSON.stringify(p);
    previewAct(p, 'agree', 'business');
    expect(JSON.stringify(p)).toBe(before);
  });
});

it('every slide has a card after it that says what the yes means', () => {
  const at: Record<string, string> = { approve_work: 'quick_delivery', approve_final: 'final_approval', approve_draft: 'sent_for_review' };
  for (const act of ['agree', 'continue', 'finish', 'approve_plan', 'approve_draft', 'approve_final', 'approve_work', 'shoot_done', 'confirm_payment', 'sent_by_hand'] as ProjectAct[]) {
    expect(slideLabel(act), act).toBeTruthy();
    const p = base(at[act] ?? 'project_discussion', act === 'approve_work' ? { flow_key: 'short_pay_after' } : {});
    expect(moveCheck(p, act, 'Asha')?.yes, act).toBeTruthy();
  }
  expect(slideLabel('pay')).toBeNull();
});

describe('agreements', () => {
  const p = base('project_discussion');
  const body = writeAgreement({ name: 'Reel or video', project: p.title, brand: 'Kavi: Looms', creator: 'Asha', clauses: [...agreementTerms(p), ...AGREEMENT_TEMPLATES[0].clauses] });
  const sent = { id: '1a2b3c4d-0000-0000-0000-000000000000', body, created_at: '2026-12-28T10:00:00Z', author: { id: 'b' } };
  it('reads back what was written', () => {
    const [a] = readAgreements([sent]);
    expect(a.name).toBe('Reel or video');
    expect(a.clauses).toHaveLength(3 + AGREEMENT_TEMPLATES[0].clauses.length);
    expect(a.clauses[1].body).toContain('₹12,000 paid in advance');
    expect(a.yes).toBeNull();
  });
  it('only the other person can agree', () => {
    const yes = (id: string) => ({ id: 'y', body: agreementYes(sent.id), created_at: '2026-12-28T11:00:00Z', author: { id } });
    expect(readAgreements([sent, yes('b')])[0].yes).toBeNull();
    expect(readAgreements([sent, yes('c')])[0].yes?.author.id).toBe('c');
  });
  it('fits in one post', () => { for (const t of AGREEMENT_TEMPLATES) expect(writeAgreement({ name: t.name, project: 'x'.repeat(200), brand: 'b'.repeat(100), creator: 'c'.repeat(100), clauses: [...agreementTerms(p), ...t.clauses] }).length).toBeLessThan(4000); });
});
