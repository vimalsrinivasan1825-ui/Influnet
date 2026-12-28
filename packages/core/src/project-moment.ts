/**
 * "What is the one thing to do on this project right now?"
 *
 * The database runs twelve stages. A person sees four steps (Agree, Create,
 * Review, Pay; quick projects three) and one job at a time: whose turn it is,
 * what to do in plain words, and the button that does it. This file is the only
 * place that turns one into the other, so the app, the website and both lists
 * always say the same thing.
 *
 * It decides words and buttons only. The API and the database still decide what
 * is allowed (AGENTS.md, "The stage machine").
 */
import { flowOf, reworkStage, type StageFlow } from './project-lifecycle';
import { isMutualSignoffStage, stageSignoffAt, stageSkipProposal } from './project-stage-guide';
import { isPaymentStageKey, outsidePaymentWay, paymentDue } from './outside-payment';
import { cancellationReasonLabel } from './project-cancellation';
import type { Side } from './project-turn';
import { otherParticipant } from './participant-display';

/** What the stage alone cannot say. `now` on each project from /api/projects. */
export interface ProjectNow {
  /** This payment step's money is in (Razorpay, or the creator confirmed it). */
  paid: boolean;
  /** Nothing is charged here: a barter project, or payments are switched off. */
  pay_by_hand: boolean;
  /** "I paid another way", still open. */
  claim: { id: string; status: 'pending' | 'rejected'; method: string; amount: number; reason: string | null } | null;
  /** The creator has handed in the draft being reviewed. */
  draft_sent: boolean;
  /** The brand asked for a change to the plan or the work, and no new version came yet. */
  fix: { body: string | null; at: string } | null;
  /** Someone wants to change the agreed terms. */
  terms_change: { id: string; by: string } | null;
}

export interface MomentProject {
  id: string | number;
  title: string;
  status: string;
  current_stage: string;
  flow_key?: string | null;
  budget?: number | string | null;
  advance_amount?: number | string | null;
  due_date?: string | null;
  deliverables?: string | null;
  is_barter?: boolean | null;
  owner_user_id: string | null;
  counterparty_user_id: string | null;
  stage_progress?: Record<string, any> | null;
  owner_confirmed_complete?: boolean | null;
  counterparty_confirmed_complete?: boolean | null;
  cancel_requested_by?: string | null;
  cancel_reason_category?: string | null;
  cancellation_reason?: string | null;
  now?: ProjectNow | null;
}

/** Every button the job card can show. The screens map each to a tap. */
export type ProjectAct =
  | 'agree' | 'change_deal' | 'answer_change'
  | 'pay' | 'paid_other' | 'confirm_payment' | 'refuse_payment' | 'withdraw_payment' | 'sent_by_hand'
  | 'continue' | 'finish'
  | 'write_plan' | 'approve_plan' | 'ask_change'
  | 'shoot_done' | 'remind'
  | 'send_draft' | 'approve_draft' | 'ask_draft_change' | 'approve_final' | 'send_work' | 'approve_work' | 'reopen_work'
  | 'agree_cancel' | 'decline_cancel' | 'agree_skip' | 'keep_step'
  | 'rate' | 'support';

/** The 3D picture on the card. Each client owns its own files. */
export type MomentArt = 'deal' | 'money' | 'coin' | 'plan' | 'camera' | 'laptop' | 'gift' | 'rocket' | 'eyes' | 'trophy' | 'chat';

export interface ProjectMoment<A extends string = ProjectAct> {
  /** 'you' is your turn, 'them' is theirs, 'none' is finished or closed. */
  turn: 'you' | 'them' | 'none';
  title: string;
  line: string;
  art: MomentArt;
  /** What the other side wrote, shown on the card. */
  note?: { by: string; body: string } | null;
  primary?: { label: string; act: A };
  secondary?: { label: string; act: A };
  /** The way back from a mistake, drawn as a quiet line under the buttons. */
  undo?: { label: string; act: A };
}

const rupees = (n: number) => `₹${n.toLocaleString('en-IN')}`;
const day = (d?: string | null) => {
  if (!d) return null;
  const at = new Date(/^\d{4}-\d{2}-\d{2}$/.test(d) ? `${d}T00:00:00` : d);
  return Number.isNaN(at.getTime()) ? null : at.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
};

export const projectSide = (p: Pick<MomentProject, 'owner_user_id'>, me: string | null | undefined): Side =>
  p.owner_user_id === me ? 'business' : 'creator';

/** The four (or three) steps a person sees. */
export function projectSteps(flow: StageFlow): string[] {
  if (!flow.stages.includes('quick_agreement')) return ['Agree', 'Create', 'Review', 'Pay'];
  return flow.stages[1] === 'quick_payment' ? ['Agree', 'Pay', 'Deliver'] : ['Agree', 'Deliver', 'Pay'];
}

/** One line of "From start to finish": the stages behind it, and the step it belongs to. */
export interface ProjectLine { label: string; stages: string[]; step: number }

export function projectLines(flow: StageFlow): ProjectLine[] {
  if (!flow.stages.includes('quick_agreement')) {
    return [
      { label: 'Deal agreed', stages: ['collaboration_started', 'project_discussion'], step: 0 },
      { label: 'Advance paid', stages: ['advance_payment'], step: 0 },
      { label: 'Plan approved', stages: ['content_planning', 'content_confirmation'], step: 1 },
      { label: 'Shoot done', stages: ['shooting_in_progress'], step: 1 },
      { label: 'Draft approved', stages: ['editing_in_progress', 'sent_for_review', 'revisions', 'final_approval'], step: 2 },
      { label: 'Final payment', stages: ['final_payment'], step: 3 },
    ];
  }
  const label: Record<string, string> = { quick_agreement: 'Deal agreed', quick_delivery: 'Work approved', quick_payment: 'Payment' };
  return flow.stages.filter((s) => label[s]).map((s, i) => ({ label: label[s], stages: [s], step: i }));
}

export interface ProjectPath {
  steps: string[];
  /** Index of the live step; steps.length when finished; -1 for a stage this build does not know. */
  step: number;
  lines: (ProjectLine & { state: 'done' | 'now' | 'next' | 'skipped'; at: string | null })[];
}

export function projectPath(p: MomentProject): ProjectPath {
  const flow = flowOf(p);
  const lines = projectLines(flow);
  const steps = projectSteps(flow);
  const finished = p.status === 'completed' || p.current_stage === 'project_completed';
  const live = finished ? lines.length : lines.findIndex((l) => l.stages.includes(p.current_stage));
  return {
    steps,
    step: finished ? steps.length : live < 0 ? -1 : lines[live].step,
    lines: lines.map((l, i) => {
      const entries = l.stages.map((s) => p.stage_progress?.[s]).filter(Boolean);
      const at = entries.map((e) => e.completed_at ?? e.skipped_at ?? null).filter(Boolean).sort().at(-1) ?? null;
      const skipped = entries.length > 0 && entries.every((e) => e.status === 'skipped');
      const state = i === live ? 'now' : live >= 0 && i < live ? (skipped ? 'skipped' : 'done') : 'next';
      return { ...l, state, at: state === 'done' || state === 'skipped' ? at : null };
    }),
  };
}

const SEND_BACK = { label: 'Not right? Send it back', act: 'reopen_work' as const };

const NO_NOW: ProjectNow = { paid: false, pay_by_hand: false, claim: null, draft_sent: true, fix: null, terms_change: null };

/** The job card, for the person looking. `partner` is the other side's name. */
export function projectMoment(p: MomentProject, me: string | null | undefined, partner: string): ProjectMoment {
  const flow = flowOf(p);
  const side = projectSide(p, me);
  const brand = side === 'business';
  const o = partner;
  const now = p.now ?? NO_NOW;
  const stage = p.current_stage;
  const total = Number(p.budget) > 0 ? rupees(Number(p.budget)) : null;
  const due = day(p.due_date);

  const you = (m: Omit<ProjectMoment, 'turn'>): ProjectMoment => ({ turn: 'you', ...m });
  const them = (title: string, line: string, art: MomentArt, more: Partial<ProjectMoment> = {}): ProjectMoment =>
    ({ turn: 'them', title, line, art, ...more });

  // ── Closed ──────────────────────────────────────────────────────────────
  if (p.status === 'cancelled') {
    return { turn: 'none', title: 'Cancelled', line: 'You both agreed to stop. Everything stays here to look back on.', art: 'chat' };
  }
  if (p.status === 'completed' || stage === 'project_completed') {
    return {
      turn: 'none', title: 'All done', art: 'trophy',
      line: total && !p.is_barter ? `${total} ${brand ? 'paid' : 'received'}.` : 'The work is finished.',
      primary: { label: `Rate ${o}`, act: 'rate' },
    };
  }
  if (!p.owner_user_id || !p.counterparty_user_id) {
    return { turn: 'none', title: 'This project has stopped', line: 'The other person deleted their account. Everything stays here to look back on.', art: 'chat' };
  }

  // ── Questions that come before the work ─────────────────────────────────
  if (p.cancel_requested_by) {
    const why = cancellationReasonLabel(p.cancel_reason_category);
    const note = p.cancellation_reason ? { by: p.cancel_requested_by === me ? 'You' : o, body: p.cancellation_reason } : null;
    return p.cancel_requested_by === me
      ? them(`${o} has to agree`, `You asked to cancel this project. Reason: ${why}.`, 'chat', { note, secondary: { label: 'Keep the project', act: 'decline_cancel' } })
      : you({
          title: `${o} wants to cancel`, line: `Reason: ${why}. Nothing closes unless you agree.`, art: 'chat', note,
          primary: { label: 'Keep the project', act: 'decline_cancel' }, secondary: { label: 'Agree to cancel', act: 'agree_cancel' },
        });
  }
  if (now.terms_change && now.terms_change.by !== me) {
    return you({
      title: `${o} asked to change the deal`, line: 'The deal stays as it is until you answer.', art: 'deal',
      primary: { label: 'See the change', act: 'answer_change' },
    });
  }
  const skip = stageSkipProposal(p.stage_progress, stage);
  if (skip) {
    const name = projectLines(flow).find((l) => l.stages.includes(stage))?.label ?? 'this step';
    return skip.by === me
      ? them(`${o} has to agree`, `You asked to skip “${name}”.`, 'chat', { secondary: { label: 'Do this step after all', act: 'keep_step' } })
      : you({
          title: 'Skip this step?', line: `${o} wants to skip “${name}”. It is skipped only if you agree.`, art: 'chat',
          primary: { label: 'Yes, skip it', act: 'agree_skip' }, secondary: { label: 'No, keep it', act: 'keep_step' },
        });
  }

  const mine = stageSignoffAt(p.stage_progress, stage, side);
  const theirs = stageSignoffAt(p.stage_progress, stage, brand ? 'creator' : 'business');
  // Both signed but it never moved (a sign-off written straight to the database).
  // Either one can push it on; a frozen project would tell both to wait.
  if (mine && theirs && isMutualSignoffStage(stage, flow)) {
    return you({ title: 'Ready to move on', line: 'You have both confirmed this step.', art: 'rocket', primary: { label: 'Continue', act: 'continue' } });
  }

  // ── Money ───────────────────────────────────────────────────────────────
  if (isPaymentStageKey(stage)) {
    const amount = paymentDue(stage, p);
    const sum = amount == null ? null : rupees(amount);
    const what = stage === 'advance_payment' ? 'advance' : stage === 'final_payment' ? 'final payment' : 'payment';
    const last = flow.transitions[stage]?.includes('project_completed');
    const byHand = now.pay_by_hand;
    /** The brand sees the money it sends, the creator the coin on its way. */
    const payArt: MomentArt = brand ? 'money' : 'coin';
    /** Approved too soon? Until the money moves, the work can still go back. */
    const undo = brand && reworkStage(stage, flow) ? SEND_BACK : undefined;

    if (now.paid) {
      const done = stage === 'final_payment' ? (brand ? p.owner_confirmed_complete : p.counterparty_confirmed_complete) : mine;
      if (done) {
        return them(last ? `${o} has to finish too` : `Waiting for ${o}`, last ? 'The project closes when you have both confirmed.' : 'The work starts when you have both confirmed.', 'coin');
      }
      const act: ProjectAct = stage === 'final_payment' ? 'finish' : 'continue';
      if (byHand && !brand) {
        return you({
          title: p.is_barter ? 'Did it arrive?' : `Did ${sum ?? 'the money'} arrive?`, art: 'coin',
          line: `${o} says it is sent. Check before you confirm.`, primary: { label: 'Yes, I got it', act },
        });
      }
      return you(last
        ? { title: 'Finish the project', line: `The ${what} is in. Confirm that the work is done too.`, art: 'trophy', primary: { label: 'Finish the project', act } }
        : { title: `The ${what} is in`, line: brand ? `${o} starts once you confirm.` : 'Confirm it to start the work.', art: 'coin', primary: { label: 'Start the work', act } });
    }

    if (byHand) {
      if (!brand) return them(p.is_barter ? `${o} is sending it` : `${o} is paying`, 'You will be asked to confirm when it arrives.', 'coin');
      return you({
        title: p.is_barter ? 'Send what you agreed' : `Pay ${sum ?? 'the agreed amount'}`, art: 'money',
        line: p.is_barter ? `${o} confirms when it arrives.` : `Pay ${o} directly, then tap below.`,
        primary: { label: p.is_barter ? 'I have sent it' : 'I have paid', act: 'sent_by_hand' }, undo,
      });
    }

    if (sum == null) {
      // The agreed terms leave nothing to charge here, and only the terms can fix that.
      return Number(p.budget) > 0
        ? { turn: 'you', title: `No ${what} is set`, line: `The deal has no amount for this step, so it cannot open by itself. Change the deal, or ask us for help.`, art: 'money', primary: { label: 'Change the deal', act: 'change_deal' }, secondary: { label: 'Ask for help', act: 'support' } }
        : you({ title: 'Set the amount', line: 'The deal has no amount yet, so there is nothing to pay.', art: 'money', primary: { label: 'Set the amount', act: 'change_deal' } });
    }

    if (now.claim?.status === 'pending') {
      const way = outsidePaymentWay(now.claim.method);
      return brand
        ? them(`${o} is checking your payment`, `You said you paid ${sum} ${way}.`, 'coin', { secondary: { label: 'Take it back', act: 'withdraw_payment' } })
        : you({
            title: `Did ${sum} arrive?`, line: `${o} says they paid ${way}. Check your account first.`, art: 'coin',
            primary: { label: 'Yes, I got it', act: 'confirm_payment' }, secondary: { label: 'Not yet', act: 'refuse_payment' },
          });
    }
    if (brand) {
      return you({
        title: stage === 'quick_payment' ? `Pay ${sum}` : `Pay the ${sum} ${stage === 'advance_payment' ? 'advance' : 'balance'}`, art: payArt,
        line: last ? 'This is the last step.' : `${o} starts after this.`,
        note: now.claim?.status === 'rejected' ? { by: `${o} has not received it`, body: now.claim.reason || 'Check the payment, then send it again.' } : null,
        primary: { label: `Pay ${sum}`, act: 'pay' }, secondary: { label: 'I paid another way', act: 'paid_other' }, undo,
      });
    }
    return them(`${o} is paying`, `${sum}, the ${what}. You will hear when it arrives.`, payArt);
  }

  const fix = now.fix;
  const fixNote = fix?.body ? { by: brand ? 'You asked for a change' : `${o} asked for a change`, body: fix.body } : null;

  switch (stage) {
    // ── Agree ─────────────────────────────────────────────────────────────
    case 'collaboration_started':
    case 'project_discussion':
    case 'quick_agreement': {
      if (mine) return them(`${o} is checking the deal`, 'You will hear as soon as they agree.', 'deal');
      const terms = [total, due ? `due ${due}` : null].filter(Boolean).join(', ');
      return you({
        title: stage === 'project_discussion' ? 'Lock the deal' : 'Check the deal', art: 'deal',
        line: stage === 'project_discussion'
          ? 'Last check of the work, the date and the amount. The advance comes next.'
          : `${terms ? `${terms}. ` : ''}${theirs ? `${o} has agreed.` : 'You both have to agree.'}`,
        primary: { label: stage === 'project_discussion' ? 'Lock it' : 'Agree', act: 'agree' },
        secondary: { label: 'Ask for a change', act: 'change_deal' },
      });
    }

    // ── Create ────────────────────────────────────────────────────────────
    case 'content_planning':
    case 'content_confirmation': {
      const planSent = stage === 'content_confirmation' || !!stageSignoffAt(p.stage_progress, 'content_planning', 'creator');
      const approved = stage === 'content_confirmation' && !!stageSignoffAt(p.stage_progress, stage, 'business');
      if (approved) {
        return brand
          ? them(`${o} can start shooting`, 'You approved the plan.', 'camera')
          : you({ title: 'Your plan is approved', line: due ? `Time to shoot. The work is due ${due}.` : 'Time to shoot.', art: 'camera', primary: { label: 'Start shooting', act: 'continue' } });
      }
      if (!planSent || fix) {
        return brand
          ? them(fix ? `${o} is changing the plan` : `${o} is writing the plan`, 'You approve it before any shooting starts.', 'plan', { note: fixNote })
          : you({
              title: fix ? 'Change the plan' : 'Send your plan', art: 'plan', note: fixNote,
              line: fix ? 'Send it again when it is ready.' : `Tell ${o} what you will shoot. A few lines are enough.`,
              primary: { label: 'Write the plan', act: 'write_plan' },
            });
      }
      return brand
        ? you({
            title: 'Read the plan', line: `${o} starts shooting once you approve.`, art: 'plan',
            primary: { label: 'Approve the plan', act: 'approve_plan' }, secondary: { label: 'Ask for a change', act: 'ask_change' },
          })
        : them(`${o} is reading your plan`, 'You can start shooting once they approve.', 'plan');
    }
    case 'shooting_in_progress':
      return brand
        ? them(`${o} is shooting`, 'Next you get a draft to check.', 'camera')
        : you({
            title: 'Time to shoot', line: due ? `The work is due ${due}.` : 'Tap below when you have everything.', art: 'camera',
            primary: { label: 'Shoot is done', act: 'shoot_done' }, secondary: { label: 'Set a reminder', act: 'remind' },
          });

    // ── Review ────────────────────────────────────────────────────────────
    case 'editing_in_progress':
      return brand
        ? them(`${o} is editing`, 'You get the draft here to check.', 'laptop')
        : you({ title: 'Send the draft', line: 'Add the video, photos or a link.', art: 'laptop', primary: { label: 'Add the draft', act: 'send_draft' } });
    case 'sent_for_review':
      if (!now.draft_sent) {
        return brand
          ? them(`${o} is adding the draft`, 'You get it here to check.', 'laptop')
          : you({ title: 'Send the draft', line: 'Add the video, photos or a link.', art: 'laptop', primary: { label: 'Add the draft', act: 'send_draft' } });
      }
      return brand
        ? you({
            title: 'Check the draft', line: 'Approve it, or say what to change.', art: 'eyes',
            primary: { label: 'Approve the draft', act: 'approve_draft' }, secondary: { label: 'Ask for a change', act: 'ask_draft_change' },
          })
        : them(`${o} is checking your draft`, 'They approve it or ask for a change.', 'eyes');
    case 'revisions':
      return brand
        ? them(`${o} is making the changes`, 'The new draft comes back to you.', 'laptop', { note: fixNote })
        : you({ title: 'Make the changes', line: `Send ${o} the new draft when it is ready.`, art: 'laptop', note: fixNote, primary: { label: 'Add the new draft', act: 'send_draft' } });
    case 'final_approval':
      if (!stageSignoffAt(p.stage_progress, stage, 'business')) {
        return brand
          ? you({ title: 'Give the final OK', line: 'You approved the draft. This opens the final payment.', art: 'eyes', primary: { label: 'Approve the final version', act: 'approve_final' }, secondary: { label: 'Ask for a change', act: 'reopen_work' } })
          : them('Draft approved', `${o} gives the final OK next.`, 'eyes');
      }
      return brand
        ? them(`${o} is sending the final files`, 'The final payment comes next.', 'laptop', { undo: SEND_BACK })
        : you({ title: 'It is approved', line: `Make sure ${o} has the final files. The payment comes next.`, art: 'trophy', primary: { label: 'Final files are sent', act: 'continue' } });

    // ── Quick projects: deliver ───────────────────────────────────────────
    case 'quick_delivery': {
      const sent = !!stageSignoffAt(p.stage_progress, stage, 'creator');
      if (sent && !fix) {
        return brand
          ? you({
              title: 'Check the work', line: 'Approve it, or say what to change.', art: 'eyes',
              primary: { label: 'Approve the work', act: 'approve_work' }, secondary: { label: 'Ask for a change', act: 'ask_change' },
            })
          : them(`${o} is checking your work`, 'They approve it or ask for a change.', 'eyes');
      }
      if (!brand && theirs) {
        return you({ title: 'Your work is approved', line: 'Confirm that everything is delivered.', art: 'trophy', primary: { label: 'Everything is delivered', act: 'continue' } });
      }
      return brand
        ? them(fix ? `${o} is making the changes` : `${o} is making it`, due ? `Due ${due}. You check it here.` : 'You check it here.', 'camera', { note: fixNote })
        : you({
            title: fix ? 'Make the changes' : 'Send your work', art: 'gift', note: fixNote,
            line: fix ? 'Send it again when it is ready.' : due ? `Add the video, photos or a link by ${due}.` : 'Add the video, photos or a link.',
            primary: { label: 'Add your work', act: 'send_work' },
          });
    }
    default:
      return you({ title: 'Open this project', line: 'This step needs a newer version of Influnet. Please update.', art: 'chat' });
  }
}

/**
 * What follows the button on the card, so nobody taps without knowing where it
 * leads. Null where the card's own line already says it.
 */
export function afterAct(p: MomentProject, act: ProjectAct | undefined, partner: string): string | null {
  const flow = flowOf(p);
  const checks = `${partner} approves it, or asks for a change.`;
  switch (act) {
    case 'write_plan': case 'send_draft': case 'send_work': return checks;
    case 'shoot_done': return 'You edit it and send the draft.';
    case 'approve_draft': return 'Your final OK, then the payment.';
    case 'approve_work': return flow.transitions.quick_delivery?.includes('quick_payment') ? 'You pay, and the project is done.' : 'The project is finished.';
    case 'agree': return p.current_stage === 'collaboration_started' ? 'One last check together, then the advance.'
      : p.current_stage !== 'quick_agreement' ? null
        : flow.transitions.quick_agreement?.includes('quick_payment') ? 'The payment, then the work.' : 'The work starts.';
    default: return null;
  }
}

/** "in 6 days", "today", "2 days late". `today` is the reader's own date. */
export function dueIn(due: string | null | undefined, today = new Date()): string | null {
  const [y, m, d] = (due ?? '').slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return null;
  const days = Math.round((Date.UTC(y, m - 1, d) - Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())) / 86_400_000);
  if (days === 0) return 'today';
  if (days === 1) return 'tomorrow';
  return days > 0 ? `in ${days} days` : `${-days} day${days === -1 ? '' : 's'} late`;
}

/**
 * "Are you sure?", asked before an approval that leads to paying or closes the
 * project. Null for every other button.
 */
export function approvalCheck(p: MomentProject, act: ProjectAct, partner: string): { title: string; body: string; yes: string; no: string } | null {
  const ask = (title: string, body: string) => ({ title, body, yes: 'Yes, approve', no: 'No, go back' });
  const flow = flowOf(p);
  const after = act === 'approve_work' ? flow.transitions.quick_delivery?.[0] : 'final_payment';
  const due = after && isPaymentStageKey(after) ? paymentDue(after, p) : null;
  const pay = p.is_barter ? `Next, you send ${partner} what you agreed.` : due ? `Next, you pay ${partner} ${rupees(due)}.` : 'The payment comes next.';
  switch (act) {
    case 'approve_draft': return ask('Approve this draft?', `Approve only if the work is right. Next is your final OK, then the payment${due && !p.is_barter ? ` of ${rupees(due)}` : ''}.`);
    case 'approve_final': return ask('Is the work complete?', `${pay} You can still send it back until you pay.`);
    case 'approve_work': return after === 'project_completed'
      ? ask('Is the work complete?', 'This finishes the project. You cannot send the work back after this.')
      : ask('Is the work complete?', `${pay} You can still send it back until you pay.`);
    default: return null;
  }
}

/** The buttons that move the project, drawn as "slide to…" in the app: a tap is too easy a yes. */
const SLIDE: Partial<Record<ProjectAct, string>> = {
  agree: 'Slide to agree', continue: 'Slide to continue', finish: 'Slide to finish',
  approve_plan: 'Slide to approve', approve_draft: 'Slide to approve', approve_final: 'Slide to approve', approve_work: 'Slide to approve',
  shoot_done: 'Slide when the shoot is done', confirm_payment: 'Slide to confirm the money', sent_by_hand: 'Slide to confirm',
};
export const slideLabel = (act: ProjectAct | undefined): string | null => (act && SLIDE[act]) || null;

/** The card after the slide: what the yes means. Null for a button that needs no second look. */
export function moveCheck(p: MomentProject, act: ProjectAct, partner: string): { title: string; body: string; yes: string; no: string } | null {
  const approve = approvalCheck(p, act, partner);
  if (approve) return approve;
  const ask = (title: string, body: string, yes: string, no = 'No, go back') => ({ title, body, yes, no });
  const flow = flowOf(p);
  const last = flow.transitions[p.current_stage]?.includes('project_completed') ?? false;
  switch (act) {
    case 'agree': return ask('Agree to this deal?', `${[Number(p.budget) > 0 && !p.is_barter ? rupees(Number(p.budget)) : null, p.deliverables?.trim() || null, day(p.due_date) ? `due ${day(p.due_date)}` : null].filter(Boolean).join(', ') || 'The work, the date and the amount stay as they are now'}.`, 'Yes, I agree');
    case 'approve_plan': return ask('Approve this plan?', `${partner} starts shooting after this.`, 'Yes, approve');
    case 'shoot_done': return ask('Is the shoot done?', 'Next, you edit it and send the draft.', 'Yes, it is done', 'Not yet');
    case 'sent_by_hand': return ask(p.is_barter ? 'Have you sent it?' : 'Have you paid?', `${partner} is asked to confirm that it arrived.`, p.is_barter ? 'Yes, I sent it' : 'Yes, I paid', 'Not yet');
    case 'confirm_payment': return ask(`Did ${p.now?.claim ? rupees(p.now.claim.amount) : 'the money'} arrive?`, 'Say yes only if the money is in your account.', 'Yes, I got it', 'Not yet');
    case 'finish': return ask('Finish this project?', 'It closes when you have both confirmed.', 'Yes, finish');
    case 'continue': return last ? ask('Finish this project?', 'This is the last step.', 'Yes, finish') : ask('Move to the next step?', `${partner} is told that you are ready.`, 'Yes, continue');
    default: return null;
  }
}

/** "Draft approved": what the undo bar says while the yes can still be taken back. */
export function doneWords(act: ProjectAct, partner: string): string {
  const words: Partial<Record<ProjectAct, string>> = {
    agree: 'Deal agreed', approve_plan: 'Plan approved', approve_draft: 'Draft approved', approve_final: 'Final version approved', approve_work: 'Work approved',
    shoot_done: 'Shoot done', continue: 'Moving on', finish: 'Project finished', confirm_payment: 'Payment confirmed', sent_by_hand: 'Payment marked as sent',
    write_plan: `Plan sent to ${partner}`, send_draft: `Draft sent to ${partner}`, send_work: `Work sent to ${partner}`,
    ask_change: 'Change asked for', ask_draft_change: 'Change asked for', reopen_work: 'Work sent back',
    paid_other: `Payment sent to ${partner} to check`, refuse_payment: `${partner} is told`, withdraw_payment: 'Payment taken back',
    agree_cancel: 'Project cancelled', decline_cancel: 'Project kept', agree_skip: 'Step skipped', keep_step: 'Step kept',
  };
  return words[act] ?? 'Done';
}

/**
 * The project as it will look once `act` has gone through, so the screen can move
 * at once instead of after the server. A picture only: the server decides, and its
 * answer replaces this one. An act it cannot foresee gives the project back unchanged.
 */
export function previewAct<P extends MomentProject>(p: P, act: ProjectAct, side: Side, extra: { note?: string; method?: string } = {}): P {
  const at = new Date().toISOString();
  const flow = flowOf(p);
  const brand = side === 'business';
  const clear: ProjectNow = { ...NO_NOW, pay_by_hand: p.now?.pay_by_hand ?? false };
  const go = (q: P, to: string | undefined): P => !to ? q : ({
    ...q, current_stage: to, now: clear,
    status: to === 'project_completed' ? 'completed' : q.status,
    stage_progress: { ...q.stage_progress, [q.current_stage]: { ...q.stage_progress?.[q.current_stage], status: 'completed', completed_at: at }, [to]: { ...q.stage_progress?.[to], status: 'current', started_at: at } },
  });
  const sign = (q: P): P => {
    const s = q.current_stage;
    const signed = { ...q, stage_progress: { ...q.stage_progress, [s]: { ...q.stage_progress?.[s], [brand ? 'owner_signoff_at' : 'creator_signoff_at']: at } } };
    return stageSignoffAt(signed.stage_progress, s, brand ? 'creator' : 'business') ? go(signed, flow.transitions[s]?.[0]) : signed;
  };
  const now = (patch: Partial<ProjectNow>): P => ({ ...p, now: { ...(p.now ?? NO_NOW), ...patch } });
  const fix = { body: extra.note ?? null, at };
  const close = (q: P): P => {
    const done = { ...q, [brand ? 'owner_confirmed_complete' : 'counterparty_confirmed_complete']: true };
    return (brand ? q.counterparty_confirmed_complete : q.owner_confirmed_complete) ? go(done, 'project_completed') : done;
  };
  switch (act) {
    case 'agree': case 'continue': case 'approve_final': case 'approve_work': return sign(p);
    case 'send_work': return sign(now({ fix: null }));
    case 'approve_plan': return p.current_stage === 'content_planning' ? sign(sign(p)) : sign(p);
    case 'write_plan': return p.current_stage === 'content_planning' ? sign(now({ fix: null })) : now({ fix: null });
    case 'shoot_done': return go(p, 'editing_in_progress');
    case 'send_draft': return p.current_stage === 'sent_for_review' ? now({ draft_sent: true }) : go(p, 'sent_for_review');
    case 'approve_draft': return go(p, 'final_approval');
    case 'ask_draft_change': return { ...go(p, 'revisions'), now: { ...clear, fix } };
    case 'ask_change': return now({ fix });
    case 'reopen_work': {
      const to = reworkStage(p.current_stage, flow);
      return to ? { ...go(p, to), now: { ...clear, fix } } : p;
    }
    case 'finish': return close(p);
    case 'confirm_payment': case 'sent_by_hand': {
      const paid = now({ paid: true, claim: null });
      return p.current_stage === 'final_payment' ? close(paid) : sign(paid);
    }
    case 'paid_other': return now({ claim: { id: '', status: 'pending', method: extra.method ?? 'other', amount: isPaymentStageKey(p.current_stage) ? paymentDue(p.current_stage, p) ?? 0 : 0, reason: null } });
    case 'withdraw_payment': return now({ claim: null });
    case 'decline_cancel': return { ...p, cancel_requested_by: null };
    case 'agree_cancel': return { ...p, status: 'cancelled' };
    default: return p;
  }
}

// ── What a button does ─────────────────────────────────────────────────────

/** The stage a posted plan, draft or change request is kept under. */
export function postStage(act: ProjectAct, current: string): string {
  if (act === 'send_draft') return 'sent_for_review';
  if (act === 'ask_draft_change') return 'revisions';
  return current;
}

export interface ActItem { id: string; stage_key: string; owner_role: string; is_required: boolean; done_at: string | null }
type Sent = { ok: boolean; error?: string | null };

/**
 * The calls behind a button that moves the project: first the person's own open
 * checklist items for that step, then the move. Every call is one the API already
 * checks, and a payment item is only ever ticked where nothing is charged
 * (`sent_by_hand`); the server refuses it anywhere else.
 */
export async function runProjectAct({ act, stage, side, items, tick, patch }: {
  act: ProjectAct;
  /** The project's current stage when the button was drawn. */
  stage: string;
  side: Side;
  items: ActItem[];
  tick: (itemId: string) => Promise<Sent>;
  patch: (body: Record<string, unknown>) => Promise<Sent>;
}): Promise<string | null> {
  const signoff = (s: string) => ({ action: 'signoff', stage_key: s });
  let ticks: string[] = [stage];
  let moves: Record<string, unknown>[];
  switch (act) {
    case 'agree': case 'continue': case 'approve_final': case 'approve_work': case 'send_work':
      moves = [signoff(stage)]; break;
    case 'confirm_payment': case 'sent_by_hand':
      moves = [stage === 'final_payment' ? { action: 'confirm_completion' } : signoff(stage)]; break;
    case 'finish': moves = [{ action: 'confirm_completion' }]; break;
    // The creator's part of the plan is the first of its two stages.
    case 'write_plan': moves = stage === 'content_planning' ? [signoff(stage)] : []; break;
    // One "approve" covers both stages of the plan: that it was shared, and that it is right.
    case 'approve_plan':
      ticks = ['content_planning', 'content_confirmation'];
      moves = (stage === 'content_planning' ? ticks : ['content_confirmation']).map(signoff); break;
    case 'shoot_done': moves = [{ action: 'advance' }]; break;
    case 'send_draft':
      ticks = [stage, 'sent_for_review'];
      moves = stage === 'sent_for_review' ? [] : [{ action: 'advance' }]; break;
    case 'approve_draft': moves = [{ action: 'advance', stage_key: 'final_approval' }]; break;
    case 'ask_draft_change': moves = [{ action: 'advance', stage_key: 'revisions' }]; break;
    case 'agree_cancel': ticks = []; moves = [{ action: 'accept_cancellation' }]; break;
    case 'decline_cancel': ticks = []; moves = [{ action: 'decline_cancellation' }]; break;
    case 'agree_skip': ticks = []; moves = [{ action: 'confirm_skip' }]; break;
    case 'keep_step': ticks = []; moves = [{ action: 'cancel_skip' }]; break;
    default: return null;
  }
  const open = items.filter((i) => ticks.includes(i.stage_key) && i.is_required && !i.done_at
    && (i.owner_role === 'both' || i.owner_role === side)
    && (act === 'sent_by_hand' || !isPaymentStageKey(i.stage_key)));
  for (const r of await Promise.all(open.map((i) => tick(i.id)))) if (!r.ok) return r.error || 'Could not save this.';
  for (const m of moves) {
    const r = await patch(m);
    if (!r.ok) return r.error || 'Could not save this.';
  }
  return null;
}

/** Projects in the order a person should look at them: their turn first, the nearest date before the rest. */
export function sortByTurn<T extends { due_date?: string | null; updated_at?: string }>(rows: { p: T; m: ProjectMoment }[]): { p: T; m: ProjectMoment }[] {
  const at = (d?: string | null) => (d ? new Date(d).getTime() : Infinity);
  return [...rows].sort((a, b) =>
    Number(b.m.turn === 'you') - Number(a.m.turn === 'you')
    || (at(a.p.due_date) === at(b.p.due_date) ? 0 : at(a.p.due_date) - at(b.p.due_date))
    || String(b.p.updated_at ?? '').localeCompare(String(a.p.updated_at ?? '')));
}


// ─── What both clients show around the job ──────────────────────────────

/** "Kavi Handlooms Pvt Ltd" reads as "Kavi Handlooms" in a button. */
const LEGAL = /[\s,]+(pvt\.?|private|public|ltd\.?|limited|llp|inc\.?)(?=[\s,.]|$)/gi;

export interface ProjectPartner {
  id: string | null;
  /** As they wrote it. */
  name: string;
  /** For buttons and sentences: a creator's first name, a brand's name without "Pvt Ltd". */
  short: string;
  deleted: boolean;
}

type Named = { name?: string | null } | null;

export function projectPartner(
  p: Pick<MomentProject, 'owner_user_id' | 'counterparty_user_id'> & { owner?: Named; counterparty?: Named },
  me: string | null | undefined,
): ProjectPartner {
  const brand = p.owner_user_id === me;
  const o = otherParticipant(brand, p.owner_user_id, p.counterparty_user_id, p.owner, p.counterparty);
  const short = o.deleted ? 'them' : brand ? o.name.split(/\s+/)[0] : o.name.replace(LEGAL, '').trim() || o.name;
  return { ...o, short };
}

/** Where the creator's plan or draft is filed, by the step that asks about it. */
const HANDED_IN: Record<string, string[]> = {
  content_planning: ['content_planning', 'content_confirmation'],
  content_confirmation: ['content_planning', 'content_confirmation'],
  sent_for_review: ['sent_for_review', 'editing_in_progress'],
  revisions: ['sent_for_review', 'editing_in_progress'],
  final_approval: ['sent_for_review', 'editing_in_progress'],
  quick_delivery: ['quick_delivery'],
  // Still there to look at while the plan is being shot, and before paying for the work.
  shooting_in_progress: ['content_planning', 'content_confirmation'],
  editing_in_progress: ['content_planning', 'content_confirmation'],
  final_payment: ['sent_for_review', 'editing_in_progress'],
  quick_payment: ['quick_delivery'],
};

/** The newest plan or draft for the step on screen. `entries` come oldest first. */
export function workOnShow<E extends { stage_key: string; author: { id: string } | null; body: string | null; link_url: string | null; file_url: string | null }>(
  p: MomentProject, entries: E[],
): E | undefined {
  if (p.status !== 'active' || p.cancel_requested_by || p.now?.fix) return undefined;
  const stages = HANDED_IN[p.current_stage] ?? [];
  return [...entries].reverse().find((e) => stages.includes(e.stage_key) && e.author?.id === p.counterparty_user_id && !!(e.body || e.link_url || e.file_url));
}

const JUDGING: ProjectAct[] = ['approve_plan', 'approve_draft', 'approve_work', 'approve_final'];
/** The button asks the brand to approve something, so show the thing itself. */
export const isJudging = (m: ProjectMoment) => !!m.primary && JUDGING.includes(m.primary.act);

/** What has been paid by the steps behind us, for the note on cancelling. */
export function paidSoFar(p: MomentProject): number {
  const done = (stage: string) => (p.stage_progress?.[stage] as { status?: string } | undefined)?.status === 'completed';
  if (done('final_payment') || done('quick_payment')) return Number(p.budget || 0);
  return done('advance_payment') ? Number(p.advance_amount || p.budget || 0) : 0;
}
