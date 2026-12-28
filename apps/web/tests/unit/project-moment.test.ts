/**
 * The one job a person sees. Two promises matter more than the wording: an open
 * project always gives somebody a button, and every button leads somewhere the
 * API allows.
 */
import { describe, expect, it, vi } from 'vitest';
import {
  STAGE_FLOWS, approvalCheck, dueIn, flowOf, postStage, reworkStage, projectMoment, projectPath, projectSteps, runProjectAct, sortByTurn,
  type ActItem, type MomentProject, type ProjectNow,
} from '@influnet/core';

const NOW: ProjectNow = { paid: false, pay_by_hand: false, claim: null, draft_sent: true, fix: null, terms_change: null };
const project = (over: Partial<MomentProject> = {}, now: Partial<ProjectNow> = {}): MomentProject => ({
  id: 1, title: 'Diwali reel', status: 'active', current_stage: 'collaboration_started', flow_key: 'full',
  budget: 20000, advance_amount: 5000, due_date: '2027-01-10', owner_user_id: 'brand', counterparty_user_id: 'maker',
  stage_progress: {}, now: { ...NOW, ...now }, ...over,
});
const both = (p: MomentProject) => ({ brand: projectMoment(p, 'brand', 'Asha'), maker: projectMoment(p, 'maker', 'Boat') });
const signed = (stage: string, ...who: ('owner' | 'creator')[]) =>
  ({ [stage]: Object.fromEntries(who.map((w) => [`${w}_signoff_at`, '2026-12-27T00:00:00Z'])) });

describe('projectMoment', () => {
  it('always gives at least one side a button, in every stage and state', () => {
    for (const [flow_key, flow] of Object.entries(STAGE_FLOWS)) {
      for (const current_stage of flow.stages) {
        if (current_stage === 'project_completed') continue;
        for (const now of [{}, { paid: true }, { pay_by_hand: true }, { draft_sent: false }, { fix: { body: 'x', at: '' } }]) {
          for (const who of [[], ['owner'], ['creator'], ['owner', 'creator']] as ('owner' | 'creator')[][]) {
            const m = both(project({ flow_key, current_stage, stage_progress: signed(current_stage, ...who) }, now));
            const where = `${flow_key}/${current_stage}/${JSON.stringify(now)}/${who}`;
            const ready = [m.brand, m.maker].filter((x) => x.turn === 'you');
            expect(ready.length, where).toBeGreaterThan(0);
            for (const r of ready) expect(r.primary, where).toBeTruthy();
          }
        }
      }
    }
  });

  it('gives shooting and editing to the creator alone', () => {
    for (const current_stage of ['shooting_in_progress', 'editing_in_progress']) {
      const m = both(project({ current_stage }));
      expect([m.brand.turn, m.maker.turn]).toEqual(['them', 'you']);
      expect(m.brand.primary).toBeUndefined();
    }
  });

  it('never offers the brand a way past an unpaid step', () => {
    const m = both(project({ current_stage: 'advance_payment' }));
    expect(m.brand.primary).toEqual({ label: 'Pay ₹5,000', act: 'pay' });
    expect(m.brand.secondary?.act).toBe('paid_other');
    expect(m.maker.turn).toBe('them');
  });

  it('asks the creator, not the brand, whether an outside payment arrived', () => {
    const claim = { id: 'c', status: 'pending' as const, method: 'upi', amount: 5000, reason: null };
    const m = both(project({ current_stage: 'advance_payment' }, { claim }));
    expect(m.maker.primary?.act).toBe('confirm_payment');
    expect(m.brand.turn).toBe('them');
    const no = both(project({ current_stage: 'advance_payment' }, { claim: { ...claim, status: 'rejected', reason: 'Not in my account' } }));
    expect(no.brand.note?.body).toBe('Not in my account');
    expect(no.brand.primary?.act).toBe('pay');
  });

  it('says so when the deal leaves nothing to charge', () => {
    expect(projectMoment(project({ current_stage: 'advance_payment', budget: null }), 'brand', 'Asha').primary?.act).toBe('change_deal');
    const m = projectMoment(project({ current_stage: 'final_payment', advance_amount: 20000 }), 'brand', 'Asha');
    expect([m.primary?.act, m.secondary?.act]).toEqual(['change_deal', 'support']);
  });

  it('hands the plan and the quick delivery back when a change is asked for', () => {
    const fix = { body: 'Shorter hook', at: '' };
    for (const p of [
      project({ current_stage: 'content_confirmation', stage_progress: signed('content_planning', 'owner', 'creator') }, { fix }),
      project({ flow_key: 'short_pay_after', current_stage: 'quick_delivery', stage_progress: signed('quick_delivery', 'creator') }, { fix }),
    ]) {
      const m = both(p);
      expect([m.brand.turn, m.maker.turn]).toEqual(['them', 'you']);
      expect(m.maker.note?.body).toBe('Shorter hook');
    }
  });

  it('puts a request to cancel before the work, and lets the other side refuse', () => {
    const m = both(project({ current_stage: 'shooting_in_progress', cancel_requested_by: 'brand', cancel_reason_category: 'other' }));
    expect([m.maker.primary?.act, m.maker.secondary?.act]).toEqual(['decline_cancel', 'agree_cancel']);
    expect(m.brand.secondary?.act).toBe('decline_cancel');
  });

  it('lets the brand take back an approval until it has paid, and only the brand', () => {
    for (const p of [project({ current_stage: 'final_payment' }), project({ flow_key: 'short_pay_after', current_stage: 'quick_payment' })]) {
      const m = both(p);
      expect(m.brand.undo?.act).toBe('reopen_work');
      expect(m.maker.undo).toBeUndefined();
      const claim = { id: 'c', status: 'pending' as const, method: 'upi', amount: 5000, reason: null };
      expect(both({ ...p, now: { ...NOW, paid: true } }).brand.undo).toBeUndefined();
      expect(both({ ...p, now: { ...NOW, claim } }).brand.undo).toBeUndefined();
    }
    expect(both(project({ current_stage: 'final_approval' })).brand.secondary?.act).toBe('reopen_work');
    expect(both(project({ current_stage: 'advance_payment' })).brand.undo).toBeUndefined();
    // Paid first: nothing was approved yet at the payment step.
    expect(both(project({ flow_key: 'short_pay_before', current_stage: 'quick_payment' })).brand.undo).toBeUndefined();
  });

  it('sends the work back to a step of the same flow', () => {
    for (const [flow_key, flow] of Object.entries(STAGE_FLOWS)) {
      for (const s of flow.stages) {
        const to = reworkStage(s, flowOf({ flow_key }));
        if (to) expect(flow.stages.indexOf(to), `${flow_key}/${s}`).toBeLessThan(flow.stages.indexOf(s));
      }
    }
  });

  it('asks before an approval, naming what has to be paid next', () => {
    const quick = project({ flow_key: 'short_pay_after', current_stage: 'quick_delivery' });
    expect(approvalCheck(quick, 'approve_work', 'Asha')?.body).toContain('you pay Asha ₹20,000');
    expect(approvalCheck({ ...quick, flow_key: 'short_pay_before' }, 'approve_work', 'Asha')?.body).toContain('finishes the project');
    expect(approvalCheck(project({ current_stage: 'final_approval' }), 'approve_final', 'Asha')?.body).toContain('₹15,000');
    expect(approvalCheck(project({ current_stage: 'sent_for_review' }), 'approve_draft', 'Asha')).toBeTruthy();
    expect(approvalCheck(project(), 'agree', 'Asha')).toBeNull();
  });

  it('counts the days to the date in whole days', () => {
    const now = new Date(2026, 11, 28, 23, 30);
    expect(['2026-12-28', '2026-12-29', '2027-01-03', '2026-12-27', '2026-12-20', null].map((d) => dueIn(d, now)))
      .toEqual(['today', 'tomorrow', 'in 6 days', '1 day late', '8 days late', null]);
  });

  it('copes with an older server that sends no `now`', () => {
    expect(() => both(project({ current_stage: 'sent_for_review', now: undefined }))).not.toThrow();
  });
});

describe('projectPath', () => {
  it('draws four steps, or three for quick projects', () => {
    expect(projectSteps(STAGE_FLOWS.full)).toHaveLength(4);
    expect(projectSteps(STAGE_FLOWS.short_pay_before)).toEqual(['Agree', 'Pay', 'Deliver']);
  });
  it('covers every stage of every flow', () => {
    for (const [flow_key, flow] of Object.entries(STAGE_FLOWS)) {
      for (const current_stage of flow.stages) expect(projectPath(project({ flow_key, current_stage })).step, current_stage).toBeGreaterThanOrEqual(0);
    }
  });
  it('marks what is done, live and skipped', () => {
    const p = projectPath(project({
      current_stage: 'editing_in_progress',
      stage_progress: { shooting_in_progress: { status: 'skipped', skipped_at: '2026-12-20T00:00:00Z' } },
    }));
    expect(p.lines.map((l) => l.state)).toEqual(['done', 'done', 'done', 'skipped', 'now', 'next']);
    expect(p.step).toBe(2);
  });
});

describe('runProjectAct', () => {
  const item = (over: Partial<ActItem>): ActItem => ({ id: 'i', stage_key: 'final_payment', owner_role: 'business', is_required: true, done_at: null, ...over });
  const run = async (act: any, stage: string, side: any, items: ActItem[] = [], fail?: string) => {
    const tick = vi.fn(async () => ({ ok: true }));
    const patch = vi.fn(async (b: any) => (b.action === fail ? { ok: false, error: 'no' } : { ok: true }));
    const error = await runProjectAct({ act, stage, side, items, tick, patch });
    return { error, ticks: tick.mock.calls.map((c: any[]) => c[0]), moves: patch.mock.calls.map((c) => c[0]) };
  };

  it('never ticks a payment item unless nothing is charged here', async () => {
    expect((await run('finish', 'final_payment', 'business', [item({})])).ticks).toEqual([]);
    expect((await run('sent_by_hand', 'final_payment', 'business', [item({})])).ticks).toEqual(['i']);
  });
  it("never ticks the other side's items", async () => {
    expect((await run('agree', 'project_discussion', 'creator', [
      item({ id: 'b', stage_key: 'project_discussion' }), item({ id: 'x', stage_key: 'project_discussion', owner_role: 'both' }),
    ])).ticks).toEqual(['x']);
  });
  it('approves the plan across its two stages, and stops at the first refusal', async () => {
    expect((await run('approve_plan', 'content_planning', 'business')).moves.map((m) => m.stage_key)).toEqual(['content_planning', 'content_confirmation']);
    const r = await run('approve_plan', 'content_planning', 'business', [], 'signoff');
    expect([r.error, r.moves.length]).toEqual(['no', 1]);
  });
  it('sends every forward move somewhere the stage may go', async () => {
    const t = STAGE_FLOWS.full.transitions;
    expect(t.sent_for_review).toContain((await run('approve_draft', 'sent_for_review', 'business')).moves[0].stage_key);
    expect(t.sent_for_review).toContain((await run('ask_draft_change', 'sent_for_review', 'business')).moves[0].stage_key);
  });
  it('keeps a draft and its change request where the review looks for them', () => {
    expect(postStage('send_draft', 'revisions')).toBe('sent_for_review');
    expect(postStage('ask_draft_change', 'sent_for_review')).toBe('revisions');
    expect(postStage('write_plan', 'content_planning')).toBe('content_planning');
  });
});

it('puts your turn first, then the nearest date', () => {
  const row = (id: string, turn: 'you' | 'them', due_date: string | null) => ({ p: { id, due_date }, m: { turn, title: '', line: '', art: 'deal' as const } });
  expect(sortByTurn([row('a', 'them', '2026-01-01'), row('b', 'you', null), row('c', 'you', '2026-02-01')]).map((r) => r.p.id)).toEqual(['c', 'b', 'a']);
});
