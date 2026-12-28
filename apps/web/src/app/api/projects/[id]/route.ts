import { NextResponse } from 'next/server';
import { withAuth, jsonError } from '@/lib/api';
import { enforceRateLimit } from '@/lib/rate-limit';
import { z } from 'zod';
import { blockingItems, paymentGateStage, type StageItem } from '@/lib/project-stage-items';
import { evaluateStageGate } from '@/lib/stage-items-gate';
import { withProjectNow } from '@/lib/project-now';
import { businessCards } from '@/lib/business-cards';
import { notifyUser } from '@/lib/notify';
import { profileNames, nameOf } from '@/lib/email/context';
import { logActivity } from '@/lib/activity';
import { logger, requestId } from '@/lib/logger';
import { captureServer } from '@/lib/analytics-server';
import { reconcileProjectPayments } from '@/lib/payments/project-payment';
import { serviceRoleClient } from '@/lib/supabase/service';
import { CANCELLATION_REASONS, cancellationReasonLabel, flowOf, isCreatorOnlyStage, participantView, type StageFlow } from '@influnet/core';

const CANCELLATION_REASON_VALUES = CANCELLATION_REASONS.map((r) => r.value) as [string, ...string[]];

const PatchProjectActionSchema = z.object({
  action: z.enum(['advance', 'signoff', 'revoke_signoff', 'propose_skip', 'confirm_skip', 'cancel_skip', 'confirm_completion', 'reopen_work', 'update_stage', 'update_project', 'request_cancellation', 'decline_cancellation', 'accept_cancellation', 'delete_project', 'restore_project']),
  stage_key: z.string().optional(),
  updates: z.any().optional(),
  title: z.string().optional(),
  description: z.string().optional(),
  deliverables: z.string().optional(),
  note: z.string().max(2000).optional(),
  // request_cancellation only. The requester's choice, shown to the other
  // side before they decide — see packages/core/src/project-cancellation.ts.
  reason_category: z.enum(CANCELLATION_REASON_VALUES).optional(),
});


/** What reopen_for_rework() (migration 235) refuses, in words. */
const REOPEN_REFUSED: Record<string, string> = {
  already_paid: 'This is already paid, so the approval cannot be taken back. Message the creator about the change.',
  payment_waiting: 'You said you paid this another way. Take that back first, then send the work back.',
  nothing_to_reopen: 'There is no approval to take back at this step. Refresh to see where it stands.',
  project_not_active: 'This project is closed or waiting on a cancellation, so the work cannot be sent back.',
  only_the_brand: 'Only the brand can send the work back.',
};

export async function GET(req: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const auth = await withAuth(req);
    if (!auth.ok) return auth.res;
    const { supabase, user } = auth;

    const { id } = await context.params;

    // Fetch single project with participant profiles
    const { data: project, error } = await supabase
      .from('campaign_projects')
      .select(`
        *,
        owner:profiles!campaign_projects_owner_user_id_fkey(id, name, role),
        counterparty:profiles!campaign_projects_counterparty_user_id_fkey(id, name, role)
      `)
      .eq('id', id)
      .single();

    if (error) {
      return jsonError(404, 'Project not found', error);
    }

    // Verify user is participant
    if (project.owner_user_id !== user.id && project.counterparty_user_id !== user.id) {
      return jsonError(403, 'Forbidden');
    }

    // Fetch project assets if any
    const { data: assets, error: assetsErr } = await supabase
      .from('project_assets')
      .select('*')
      .eq('project_id', id)
      .order('created_at', { ascending: false });

    if (assetsErr) {
      return jsonError(500, 'Failed to fetch project assets', assetsErr);
    }

    // Additive: who the OTHER party is, with the shared "Deleted account"
    // label when they are gone (migration 161). `project` keeps its shape.
    const viewerIsOwner = project.owner_user_id === user.id;
    const other_party = participantView(
      viewerIsOwner ? project.counterparty_user_id : project.owner_user_id,
      viewerIsOwner ? project.counterparty : project.owner,
    );

    // Their public page, so the project can link to it. The page keeps its own
    // rule about who may open it; a shared project already satisfies it.
    const otherIsBrand = !viewerIsOwner;
    const [[withNow], username] = await Promise.all([
      withProjectNow(supabase, [project]),
      other_party.deleted || !other_party.id ? null
        : otherIsBrand
          ? businessCards([other_party.id]).then((m) => m.get(other_party.id!)?.username ?? null)
          : supabase.from('influencer_profiles').select('username').eq('user_id', other_party.id).maybeSingle()
              .then(({ data }: { data: { username?: string | null } | null }) => data?.username ?? null),
    ]);
    return NextResponse.json({ project: withNow, assets: assets || [], other_party: { ...other_party, username } });
  } catch (error: any) {
    return jsonError(500, 'Internal server error', error);
  }
}

/** The database's own refusals (migration 222) are answers, not server faults. */
function stageWriteError(fallback: string, err: { message?: string }) {
  if (err.message?.includes('short_project_payment_required')) {
    return jsonError(409, 'The payment for this project hasn’t been received yet, so it can’t be completed.');
  }
  if (err.message?.includes('stage_violation')) {
    return jsonError(409, 'This project has already moved on. Refresh to see where it stands.');
  }
  return jsonError(500, fallback, err);
}

export async function PATCH(req: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const auth = await withAuth(req);
    if (!auth.ok) return auth.res;
    const { supabase, user } = auth;

    const { id } = await context.params;
    const log = logger.child({
      route: 'PATCH /api/projects/[id]',
      requestId: requestId(req),
      projectId: id,
      userId: user.id,
    });

    // Rate limit: project mutations are high-impact actions.
    const limited = await enforceRateLimit(req, {
      bucket: 'projects:update', limit: 20, windowMs: 60_000, key: user.id,
    });
    if (limited) return limited;

    let body;
    try {
      body = await req.json();
    } catch (e) {
      return jsonError(400, 'Invalid JSON body');
    }

    const result = PatchProjectActionSchema.safeParse(body);
    if (!result.success) {
      return NextResponse.json({ error: 'Validation failed', details: result.error.format() }, { status: 400 });
    }

    // Verify user is participant. Select only columns that always exist so this
    // works even before the completion-confirmation migration (056) is applied;
    // the confirm_completion branch reads those columns separately.
    const { data: project, error: fetchErr } = await supabase
      .from('campaign_projects')
      .select('id, title, owner_user_id, counterparty_user_id, current_stage, stage_progress, flow_key')
      .eq('id', id)
      .single();

    if (fetchErr || !project) {
      return jsonError(404, 'Project not found', fetchErr);
    }
    if (project.owner_user_id !== user.id && project.counterparty_user_id !== user.id) {
      return jsonError(403, 'Forbidden');
    }

    let { action, stage_key: askedStage } = result.data;
    const { STAGES, ALLOWED_TRANSITIONS, STAGE_ACTOR, STAGE_LABELS, Stage } = require('@/lib/project-lifecycle');
    // Flow-aware: get the stage list and transitions for this project.
    const flow: StageFlow = flowOf(project);

    // Legacy safety net. Migration 071 stopped creating 'pending_acceptance'
    // projects (terms now live in project_proposals until accepted), but rows
    // created by 069 can still be sitting in that state on a database that
    // hasn't caught up. Without this gate such a project renders as a normal
    // live one and a single "Advance stage" click would start work neither
    // side ever agreed to. Read separately so it degrades cleanly if the
    // column isn't there.
    const { data: statusRow } = await supabase
      .from('campaign_projects')
      .select('status')
      .eq('id', id)
      .maybeSingle();
    if (statusRow?.status === 'pending_acceptance') {
      return jsonError(
        409,
        'These terms have not been accepted by both sides yet, so this project cannot move. Accept or decline them from the conversation first.',
      );
    }

    // A cancelled project is a frozen record — no further changes beyond
    // the cancellation RPCs (which already check for this themselves).
    // Without this gate the advance/signoff/skip flows proceed until they
    // hit the UPDATE policy (status <> 'cancelled') and return an opaque RLS
    // error instead of a clean message.
    if (statusRow?.status === 'cancelled') {
      return jsonError(
        409,
        'This project has been cancelled. The record is available for reference, but no further changes can be made.',
      );
    }

    // Get user's role in the project
    const userRole = project.owner_user_id === user.id ? 'business' : 'creator';
    // The other participant — the person to notify when this user acts.
    const counterpartyId =
      userRole === 'business' ? project.counterparty_user_id : project.owner_user_id;
    // The other participant deleted their account (migration 161). The project,
    // its ledger and its invoices are kept as a record for the survivor, but
    // nothing can be signed off, paid, cancelled or changed with nobody on the
    // other side. Hiding it from your own list and restoring it still work.
    if (!counterpartyId && action !== 'delete_project' && action !== 'restore_project') {
      return jsonError(
        409,
        'The other participant has deleted their account, so this project is now a read-only record.',
      );
    }
    const recipientRole = userRole === 'business' ? 'creator' : 'business';
    const projectLabel = project.title ? `“${project.title}”` : 'Your project';
    const projectLink = `/dashboard/projects/${id}`;
    // Names for the email templates below. Fetched once for every branch —
    // this handler has eight notify sites and each would otherwise repeat the
    // same two-id lookup.
    const names = await profileNames([counterpartyId, user.id]);
    const actorName = nameOf(names, user.id);
    const recipientName = nameOf(names, counterpartyId);
    const projectName = project.title || 'your project';

    // The screen says which step it is confirming. If the project moved on
    // meanwhile (a double tap, the other side, a slow phone), confirming the step
    // it is on NOW would sign something this person never looked at.
    if (action === 'signoff' && askedStage && askedStage !== project.current_stage) {
      const { data: fresh } = await supabase
        .from('campaign_projects').select('*').eq('id', id).single();
      return NextResponse.json({ project: fresh, alreadyMoved: true });
    }

    // Shooting and editing are finished by the creator alone (migration 232).
    // Apps that still send a sign-off there mean the same thing by it.
    if (action === 'signoff' && isCreatorOnlyStage(project.current_stage, flow)) {
      if (userRole !== 'creator') {
        return jsonError(409, 'The creator finishes this step on their own. There is nothing for you to confirm yet.');
      }
      action = 'advance';
      askedStage = undefined;
    }

    // 1) Advance to next stage
    if (action === 'advance') {
      const currentIdx = flow.stages.indexOf(project.current_stage);
      if (currentIdx === -1) {
        return jsonError(400, 'Invalid current stage');
      }

      const currentStageActor = flow.actor[project.current_stage] || 'either';
      if (currentStageActor !== 'either' && currentStageActor !== userRole) {
        return jsonError(403, `Only the ${currentStageActor} can advance the stage from ${project.current_stage}`);
      }

      // Validate the requested TRANSITION before the checklist gate.
      //
      // Order matters for the message the caller gets. With the gate first, an
      // illegal jump (collaboration_started → project_completed) was answered
      // with "Complete the required checklist items" — which is true but
      // describes the wrong problem entirely, and would send someone off to tick
      // boxes that were never going to help. Answer the question they actually
      // got wrong. Both checks still run; only the order changed.
      const stage_key = askedStage;
      let nextStage: string;

      if (stage_key) {
        // Enforce transition map
        const allowed = flow.transitions[project.current_stage] || [];
        if (!allowed.includes(stage_key)) {
          return jsonError(400, `Invalid stage transition from ${project.current_stage} to ${stage_key}`);
        }
        nextStage = stage_key;
      } else {
        if (currentIdx >= flow.stages.length - 1) {
          return jsonError(400, 'Already at final stage');
        }
        // Default target = the stage's only legal transition, NOT the next
        // array element. The explicit-stage_key branch above already validates
        // against flow.transitions; this branch skipped that check entirely
        // and walked the array, so a bare "Advance" on `revisions` jumped to
        // `final_approval` — past the re-review that flow.transitions.revisions
        // exists to require.
        //
        // A forking stage (sent_for_review) has no single default and must be
        // told which way to go, which is what the review fork's buttons do.
        const defaultNext: string[] = flow.transitions[project.current_stage] || [];
        if (defaultNext.length !== 1) {
          return jsonError(
            400,
            `The ${flow.labels[project.current_stage] || project.current_stage} stage needs an explicit decision — pick where it goes next.`,
          );
        }
        nextStage = defaultNext[0];
      }

      // Completion is DUAL-CONFIRM (see 1b and migration 056) — but this older
      // `advance` path could still walk straight into 'project_completed', and
      // flow.actor['final_payment'] is 'business'. That meant a brand alone
      // could close a project the creator never agreed was finished, which ends
      // the change-request window, locks the workspace, and now also publishes
      // the collaboration and a rating on the creator's public profile.
      // Completion has exactly one door, and it is confirm_completion.
      if (nextStage === 'project_completed') {
        return jsonError(
          400,
          'Completion needs both sides. Use “Confirm completion” — the project closes once you and the other party have both confirmed.',
        );
      }

      // Everything else moves when BOTH sides sign off. `advance` used to be let
      // through here as well, so one side could walk a project past stages the
      // other never agreed to (BRUTAL_FLOW_TEST_2026-12-25, bug 2). The
      // database refuses it too, since migration 222.
      if (!flow.nonSignoffStages.has(project.current_stage)) {
        return jsonError(
          409,
          'This step needs both of you. Open the project and confirm it; it moves on once you have both confirmed.',
        );
      }

      // Gate: every REQUIRED checklist item of the current stage must be done
      // before the project can move on. Enforced here (not just in the UI) so a
      // direct PATCH can't skip payment/approval gates.
      //
      // evaluateStageGate MATERIALISES the checklist before reading it. It used
      // to read whatever rows existed, and rows were only ever created by
      // GET /stage-items — so a project nobody had opened had no rows, nothing
      // to block on, and every gate stood open, including the two money gates.
      // See lib/stage-items-gate.ts.
      const gate = await evaluateStageGate(supabase, id, project.current_stage, flow);
      if (gate.reason === 'unavailable') {
        log.warn('stage checklist unavailable, skipping gate', { stage: project.current_stage });
      }
      if (!gate.open) {
        if (gate.reason === 'not_seeded') {
          log.error('stage checklist missing for a stage that requires items', {
            stage: project.current_stage,
          });
        }
        return NextResponse.json(
          {
            error: gate.reason === 'not_seeded'
              ? 'We could not verify this stage’s checklist, so the project has not been moved. Open the project and try again.'
              : 'Complete the required checklist items before advancing.',
            blocking: gate.blocking,
          },
          { status: 409 },
        );
      }

      // Mark current stage as completed in stage_progress
      const stageProgress = (project.stage_progress || {}) as Record<string, any>;
      stageProgress[project.current_stage] = {
        ...(stageProgress[project.current_stage] || {}),
        status: 'completed',
        completed_at: new Date().toISOString(),
      };

      stageProgress[nextStage] = {
        ...(stageProgress[nextStage] || {}),
        status: 'current',
        started_at: new Date().toISOString(),
      };

      const { data: updated, error: updateErr } = await supabase
        .from('campaign_projects')
        .update({
          current_stage: nextStage,
          stage_progress: stageProgress,
          status: nextStage === 'project_completed' ? 'completed' : 'active',
          updated_at: new Date().toISOString(),
        })
        .eq('id', id)
        .select()
        .single();

      if (updateErr) return stageWriteError('Failed to advance stage', updateErr);

      // Audit trail: who moved which project from which stage to which.
      log.info('project stage advanced', { from: project.current_stage, to: nextStage, actor: userRole });
      captureServer('project_stage_advanced', user.id, {
        project_id: id, from: project.current_stage, to: nextStage, via: 'advance', actor_role: userRole,
      }, req);

      // Timeline entry. The review fork gets its own verbs.
      const advanceActivity =
        project.current_stage === 'sent_for_review' && nextStage === 'revisions'
          ? { type: 'revisions_requested' as const, summary: 'Requested revisions on the draft' }
          : project.current_stage === 'sent_for_review' && nextStage === 'final_approval'
          ? { type: 'draft_approved' as const, summary: 'Approved the draft' }
          : { type: 'stage_advanced' as const, summary: `Moved the project to ${flow.labels[nextStage] || nextStage}` };
      await logActivity(supabase, {
        projectId: id, actorUserId: user.id, ...advanceActivity,
        metadata: { from: project.current_stage, to: nextStage },
      });

      // Tell the counterparty the stage moved, and whether the ball is now in
      // their court. Best-effort — never blocks the response on a failed write.
      if (counterpartyId) {
        const nextActor = flow.actor[nextStage] || 'either';
        const yourTurn = nextActor === 'either' || nextActor === recipientRole;
        await notifyUser({
          userId: counterpartyId,
          type: 'project_stage',
          title: `${projectLabel} moved to ${flow.labels[nextStage] || nextStage}`,
          body: yourTurn
            ? "It's your turn to move this project forward."
            : `Now waiting on the ${nextActor === 'business' ? 'brand' : 'creator'}.`,
          link: projectLink,
          // The handler already knows whose move it is, so say so: "your turn"
          // is a different email from "FYI, it moved".
          email: yourTurn
            ? {
                templateId: 'project_action_needed',
                dedupeKey: `stage_turn:${id}:${nextStage}`,
                data: {
                  recipientName,
                  projectName,
                  stage: nextStage,
                  action: `${actorName} moved this to ${flow.labels[nextStage] || nextStage}. It cannot move on until you act.`,
                  waitingSince: null,
                  dashboardUrl: projectLink,
                },
              }
            : {
                templateId: 'project_stage',
                dedupeKey: `stage:${id}:${nextStage}`,
                data: {
                  recipientName,
                  projectName,
                  stage: nextStage,
                  actorName,
                  note: null,
                  dashboardUrl: projectLink,
                },
              },
        });
      }

      return NextResponse.json({ project: updated });
    }

    // 1a) Bilateral stage sign-off (Guided mode). Each side confirms the current
    // stage; when BOTH have confirmed (and the required checklist items are done)
    // the project auto-advances to the next stage. Sign-off state lives in the
    // stage_progress JSONB (owner_signoff_at / creator_signoff_at) so no new
    // table/migration is needed. Special stages (review fork, final payment) keep
    // their own controls and are rejected here.
    if (action === 'signoff' || action === 'revoke_signoff') {
      const { isMutualSignoffStage } = require('@/lib/project-stage-guide');
      const currentStage = project.current_stage as string;
      const currentIdx = flow.stages.indexOf(currentStage);
      if (currentIdx === -1) return jsonError(400, 'Invalid current stage');
      if (!isMutualSignoffStage(currentStage, flow)) {
        return jsonError(400, `The ${flow.labels[currentStage] || currentStage} stage does not use sign-off.`);
      }

      if (action === 'revoke_signoff') {
        const { error: revErr } = await supabase.rpc('revoke_stage_signoff', {
          p_project_id: Number(id),
          p_stage: currentStage,
        });
        if (revErr) return jsonError(500, 'Failed to revoke sign-off', revErr);
        const { data: updated } = await supabase
          .from('campaign_projects').select('*').eq('id', id).single();
        return NextResponse.json({ project: updated });
      }

      // Gate: required checklist items must be done before this side can sign
      // off. Same materialise-then-evaluate as the advance path — sign-off is
      // how half of the stages are left, so leaving it on the old read-only
      // check would have kept the bypass alive for most of the pipeline.
      //
      // One exception, for quick_delivery: the creator hands the work over, then
      // the brand ticks "delivery confirmed" and signs. The creator's signature
      // needs only the creator's own items, or they would have to come back and
      // confirm again after the brand did. The brand's signature, and any
      // signature that would move the project, still needs every item.
      const otherSigned = Boolean((project.stage_progress as Record<string, any> | null)
        ?.[currentStage]?.[userRole === 'business' ? 'creator_signoff_at' : 'owner_signoff_at']);
      const handingOver = currentStage === 'quick_delivery' && userRole === 'creator' && !otherSigned;
      const gate = await evaluateStageGate(supabase, id, currentStage, flow, handingOver ? 'creator' : undefined);
      if (gate.reason === 'unavailable') {
        log.warn('stage checklist unavailable, skipping gate', { stage: currentStage });
      }
      if (!gate.open) {
        if (gate.reason === 'not_seeded') {
          log.error('stage checklist missing for a stage that requires items', { stage: currentStage });
        }
        return NextResponse.json(
          {
            error: gate.reason === 'not_seeded'
              ? 'We could not verify this stage’s checklist, so your confirmation was not recorded. Open the project and try again.'
              // Names the steps: the project screen has no checklist on it, so
              // "complete the required steps" alone left people stuck.
              : `Before you confirm this stage, tick: ${gate.blocking.join(', ')}.`,
            blocking: gate.blocking,
          },
          { status: 409 },
        );
      }

      // Where this stage goes if BOTH sides have now signed. Computed here, not
      // in SQL, because ALLOWED_TRANSITIONS (packages/core) is the single source
      // of truth for the transition map — including the revisions →
      // sent_for_review back-edge that an index-based guess gets wrong. The RPC
      // only advances when both signatures are actually present, so passing a
      // target cannot move a stage nobody agreed to.
      //
      // A sign-off stage has exactly one exit by definition; anything with a
      // fork (sent_for_review) is in NON_SIGNOFF_STAGES and never reaches here.
      // Bail rather than guess if that ever stops being true.
      const allowedNext: string[] = flow.transitions[currentStage] || [];
      if (currentIdx < flow.stages.length - 1 && allowedNext.length !== 1) {
        return jsonError(
          500,
          `The ${flow.labels[currentStage] || currentStage} stage has no single next step, so it can't advance by sign-off.`,
        );
      }
      const candidateNext = currentIdx < flow.stages.length - 1 ? allowedNext[0] : null;

      // Atomic: the RPC takes a row lock, re-reads stage_progress, writes ONLY
      // this side's keys and advances only if both are present (migration 114).
      //
      // This used to be a read-modify-write in JS over the whole jsonb column.
      // Two people confirming at the same instant both read a state with neither
      // signature, and the second write — built from a stale snapshot — blanked
      // the first. enforce_project_consent caught it and raised
      // consent_violation, which surfaced as a 500 while the losing side's
      // confirmation vanished and the stage stuck. See the migration for the
      // reproduction.
      const { data: signoffResult, error: updErr } = await supabase.rpc('record_stage_signoff', {
        p_project_id: Number(id),
        p_stage: currentStage,
        p_next_stage: candidateNext,
      });
      if (updErr) return stageWriteError('Failed to record sign-off', updErr);

      // The stage moved while this request was in flight — the other side got
      // there first, or this is a double-click. Not an error: the user's intent
      // (this stage is confirmed) is already satisfied.
      if (signoffResult?.ok === false) {
        if (signoffResult.reason === 'stage_moved') {
          const { data: fresh } = await supabase
            .from('campaign_projects').select('*').eq('id', id).single();
          return NextResponse.json({ project: fresh, alreadyMoved: true });
        }
        if (signoffResult.reason === 'cancelled') {
          return jsonError(409, 'This project has been cancelled, so it can no longer be confirmed.');
        }
      }

      const bothSigned = Boolean(signoffResult?.both_signed);
      const nextStage: string | null = signoffResult?.advanced ? candidateNext : null;

      const { data: updated } = await supabase
        .from('campaign_projects').select('*').eq('id', id).single();

      log.info('project stage sign-off', { stage: currentStage, actor: userRole, bothSigned, advancedTo: nextStage });
      // Only the sign-off that actually moves the stage is a funnel step; the
      // first of the two signatures is not.
      if (nextStage) {
        captureServer('project_stage_advanced', user.id, {
          project_id: id, from: currentStage, to: nextStage, via: 'signoff', actor_role: userRole,
        }, req);
      }

      if (nextStage) {
        await logActivity(supabase, {
          projectId: id, actorUserId: user.id, type: 'stage_advanced',
          summary: `Confirmed ${flow.labels[currentStage] || currentStage} — both sides agreed, moved to ${flow.labels[nextStage] || nextStage}`,
          metadata: { from: currentStage, to: nextStage, both: true },
        });
      } else {
        await logActivity(supabase, {
          projectId: id, actorUserId: user.id, type: 'stage_signoff',
          summary: `Confirmed the ${flow.labels[currentStage] || currentStage} stage`,
          metadata: { stage: currentStage },
        });
      }

      if (counterpartyId) {
        await notifyUser({
          userId: counterpartyId,
          type: 'project_stage',
          title: nextStage
            ? `${projectLabel} moved to ${flow.labels[nextStage] || nextStage}`
            : `${projectLabel}: ${flow.labels[currentStage] || currentStage} confirmed`,
          body: nextStage
            ? 'Both sides confirmed — the project moved to the next stage.'
            : `The ${userRole === 'business' ? 'brand' : 'creator'} confirmed this stage. Confirm on your side to move forward.`,
          link: projectLink,
          // No nextStage means only one side has signed off, so the mail is a
          // request for the other signature rather than a progress report.
          email: nextStage
            ? {
                templateId: 'project_stage',
                dedupeKey: `signoff_moved:${id}:${nextStage}`,
                data: {
                  recipientName,
                  projectName,
                  stage: nextStage,
                  actorName,
                  note: null,
                  dashboardUrl: projectLink,
                },
              }
            : {
                templateId: 'project_action_needed',
                dedupeKey: `signoff_awaiting:${id}:${currentStage}`,
                data: {
                  recipientName,
                  projectName,
                  stage: currentStage,
                  action: `${actorName} confirmed this stage. Confirm on your side to move the project forward.`,
                  waitingSince: null,
                  dashboardUrl: projectLink,
                },
              },
        });
      }

      return NextResponse.json({ project: updated, both_confirmed: bothSigned });
    }

    // 1a-skip) Skip a stage by MUTUAL consent. One side proposes, the other
    // confirms; only then does the project move past the (skippable) stage.
    // Payment / final-approval / review / terminal stages can never be skipped.
    if (action === 'propose_skip' || action === 'confirm_skip' || action === 'cancel_skip') {
      const { isSkippableStage } = require('@/lib/project-stage-guide');
      const currentStage = project.current_stage as string;
      const currentIdx = flow.stages.indexOf(currentStage);
      if (currentIdx === -1) return jsonError(400, 'Invalid current stage');
      if (!isSkippableStage(currentStage, flow)) {
        return jsonError(400, `The ${flow.labels[currentStage] || currentStage} stage can’t be skipped.`);
      }

      const stageProgress = (project.stage_progress || {}) as Record<string, any>;
      const entry = { ...(stageProgress[currentStage] || { status: 'current', started_at: new Date().toISOString() }) };
      const now = new Date().toISOString();

      if (action === 'cancel_skip') {
        entry.skip_proposed_by = null;
        entry.skip_proposed_at = null;
        stageProgress[currentStage] = entry;
        const { data: updated, error: e } = await supabase
          .from('campaign_projects')
          .update({ stage_progress: stageProgress, updated_at: now })
          .eq('id', id).select().single();
        if (e) return jsonError(500, 'Failed to cancel the skip', e);
        return NextResponse.json({ project: updated });
      }

      if (action === 'propose_skip') {
        entry.skip_proposed_by = user.id;
        entry.skip_proposed_at = now;
        stageProgress[currentStage] = entry;
        const { data: updated, error: e } = await supabase
          .from('campaign_projects')
          .update({ stage_progress: stageProgress, updated_at: now })
          .eq('id', id).select().single();
        if (e) return jsonError(500, 'Failed to propose the skip', e);
        if (counterpartyId) {
          await notifyUser({
            userId: counterpartyId,
            type: 'project_stage',
            title: `${projectLabel}: skip proposed`,
            body: `The ${userRole === 'business' ? 'brand' : 'creator'} suggested skipping the ${flow.labels[currentStage] || currentStage} stage. Confirm or reject it.`,
            link: projectLink,
            email: {
              templateId: 'project_action_needed',
              dedupeKey: `skip_proposed:${id}:${currentStage}`,
              data: {
                recipientName,
                projectName,
                stage: currentStage,
                action: `${actorName} proposed skipping the ${flow.labels[currentStage] || currentStage} stage. It stays where it is until you confirm or reject.`,
                waitingSince: null,
                dashboardUrl: projectLink,
              },
            },
          });
        }
        return NextResponse.json({ project: updated });
      }

      // confirm_skip — must be the OTHER party confirming a pending proposal.
      const proposedBy = entry.skip_proposed_by;
      if (!proposedBy) return jsonError(400, 'No skip has been proposed for this stage.');
      if (proposedBy === user.id) return jsonError(400, 'The other party has to confirm the skip you proposed.');
      if (currentIdx >= flow.stages.length - 1) return jsonError(400, 'Already at the final stage');

      // Same rule as sign-off above: the transition map decides where a stage
      // leads, never the array order. No skippable stage forks or loops today,
      // so this is defence in depth rather than a live fix — but it is the
      // identical hazard, and leaving one of the two paths advancing by index
      // is how they drift apart again.
      const skipAllowed: string[] = flow.transitions[currentStage] || [];
      if (skipAllowed.length !== 1) {
        return jsonError(
          500,
          `The ${flow.labels[currentStage] || currentStage} stage has no single next step, so it can't be skipped.`,
        );
      }
      const skipNext = skipAllowed[0];
      entry.status = 'skipped';
      entry.skipped_at = now;
      entry.skip_confirmed_by = user.id;
      entry.skip_proposed_by = null;
      entry.skip_proposed_at = null;
      stageProgress[currentStage] = entry;
      stageProgress[skipNext] = { ...(stageProgress[skipNext] || {}), status: 'current', started_at: now };

      const { data: updated, error: e } = await supabase
        .from('campaign_projects')
        .update({
          stage_progress: stageProgress,
          current_stage: skipNext,
          status: skipNext === 'project_completed' ? 'completed' : 'active',
          updated_at: now,
        })
        .eq('id', id).select().single();
      if (e) return stageWriteError('Failed to skip the stage', e);

      log.info('project stage skipped', { stage: currentStage, to: skipNext, by: userRole });
      captureServer('project_stage_skipped', user.id, {
        project_id: id, from: currentStage, to: skipNext, actor_role: userRole,
      }, req);
      await logActivity(supabase, {
        projectId: id, actorUserId: user.id, type: 'stage_skipped',
        summary: `Skipped the ${flow.labels[currentStage] || currentStage} stage — both sides agreed`,
        metadata: { from: currentStage, to: skipNext },
      });
      if (counterpartyId) {
        await notifyUser({
          userId: counterpartyId,
          type: 'project_stage',
          title: `${projectLabel} skipped ${flow.labels[currentStage] || currentStage}`,
          body: `Both sides agreed to skip it — now on ${flow.labels[skipNext] || skipNext}.`,
          link: projectLink,
          email: {
            templateId: 'project_stage',
            dedupeKey: `skip_confirmed:${id}:${currentStage}`,
            data: {
              recipientName,
              projectName,
              stage: skipNext,
              actorName,
              note: `Both sides agreed to skip the ${flow.labels[currentStage] || currentStage} stage.`,
              dashboardUrl: projectLink,
            },
          },
        });
      }
      return NextResponse.json({ project: updated });
    }

    // 1a-back) The brand approved too soon and sends the work back. The rules
    // (brand only, nothing paid, a note) live in the function, under a row lock.
    if (action === 'reopen_work') {
      if (userRole !== 'business') return jsonError(403, 'Only the brand can send the work back.');
      const note = result.data.note?.trim();
      if (!note) return jsonError(400, 'Say what should change.');
      if (askedStage && askedStage !== project.current_stage) {
        return jsonError(409, 'This project has already moved on. Refresh to see where it stands.');
      }
      // A payment Razorpay took whose webhook never came still counts as paid.
      const admin = serviceRoleClient();
      if (admin) await reconcileProjectPayments(admin, Number(id));

      const { data: moved, error: backErr } = await supabase.rpc('reopen_for_rework', { p_project_id: Number(id), p_note: note });
      if (backErr) {
        const why = Object.keys(REOPEN_REFUSED).find((k) => backErr.message?.includes(k));
        return why ? jsonError(409, REOPEN_REFUSED[why]) : stageWriteError('Failed to send the work back', backErr);
      }
      const { data: updated } = await supabase.from('campaign_projects').select('*').eq('id', id).single();
      log.info('project reopened for rework', { from: moved?.from, to: moved?.to });
      captureServer('project_stage_advanced', user.id, {
        project_id: id, from: moved?.from, to: moved?.to, via: 'reopen', actor_role: userRole,
      }, req);
      await logActivity(supabase, {
        projectId: id, actorUserId: user.id, type: 'revisions_requested',
        summary: 'Took back the approval and asked for a change', metadata: moved ?? {},
      });
      await notifyUser({
        userId: counterpartyId!,
        type: 'project_stage',
        title: `${projectLabel}: a change was asked for`,
        body: `${actorName} took back the approval and asked for a change. Open it to see what.`,
        link: projectLink,
        email: {
          templateId: 'project_action_needed',
          // Every time it happens is news, so not keyed on the stage alone.
          dedupeKey: `reopened:${id}:${Date.now()}`,
          data: {
            recipientName,
            projectName,
            stage: moved?.to,
            action: `${actorName} took back the approval and asked for a change. Send a new version when it is ready.`,
            waitingSince: null,
            dashboardUrl: projectLink,
          },
        },
      });
      return NextResponse.json({ project: updated });
    }

    // 1b) Dual-confirm completion: BOTH participants must confirm before a
    // project reaches 'project_completed' (which unlocks reviews + means paid).
    if (action === 'confirm_completion') {
      // The stage carrying the payment gate item — NOT "the stage just before
      // project_completed" by position. Those coincide for 'full' and
      // 'short_pay_after' but not for 'short_pay_before', whose last stage
      // before completion is quick_delivery, not the payment stage. See
      // paymentGateStage()'s own comment for why this bit anyone reading it.
      const terminalStage = paymentGateStage(flow);
      if (project.current_stage !== terminalStage) {
        return jsonError(400, 'Completion can only be confirmed at the terminal payment stage');
      }
      // Pay-first projects still owe the delivery after the payment stage. They
      // finish when both sides sign the delivery off, not here.
      if (!(flow.transitions[terminalStage!] || []).includes('project_completed')) {
        return jsonError(409, 'The delivery is still to come. The project completes once you have both confirmed it.');
      }

      // The CREATOR may not confirm completion while the final payment gate is
      // still open. Completing publishes the collaboration and a rating on their
      // public profile and closes the change-request window — so "done" has to
      // mean "and I was paid".
      //
      // Every other stage checks its required items before it can move; this one
      // never did, which made final_payment the one gate a project could walk
      // past. When in-app payments are configured that item only opens on a
      // signed webhook, so this is a real money check, not a checkbox.
      //
      // Deliberately one-sided. The BUSINESS is the payer: if they want to close
      // a project having settled off-platform, that is their money and their
      // call, and blocking them would strand every manual-payment project. The
      // creator is the one who needs protecting here, and they still hold the
      // other half of the dual-confirm either way.
      if (userRole === 'creator') {
        // Materialise-then-evaluate, like the other two gates. This is the last
        // money check in the pipeline: without it a creator can be talked into
        // marking a project complete — which publishes it and closes the
        // change-request window — before the final payment has landed.
        const finalGate = await evaluateStageGate(supabase, id, terminalStage!, flow);
        if (finalGate.reason === 'unavailable') {
          log.warn('final payment checklist unavailable, skipping gate');
        }
        if (!finalGate.open) {
          if (finalGate.reason === 'not_seeded') {
            log.error('final_payment checklist missing');
          }
          return NextResponse.json(
            {
              error:
                'The final payment hasn’t been recorded yet. Once it is, you can confirm the project is complete.',
              blocking: finalGate.blocking,
            },
            { status: 409 },
          );
        }
      }

      // Under a row lock, writing only this side's answer (migration 222). Two
      // people confirming at once used to overwrite each other and one got a 500.
      const { data: confirmed, error: updateErr } = await supabase.rpc('record_completion_confirmation', {
        p_project_id: Number(id),
        p_stage: terminalStage!,
      });
      if (updateErr) return stageWriteError('Failed to confirm completion', updateErr);

      const { data: updated } = await supabase
        .from('campaign_projects').select('*').eq('id', id).single();
      const bothConfirmed = Boolean(confirmed?.both);
      // A double tap, or the project moved while this was in flight: nothing new
      // to record or announce, just hand back where it stands.
      if (!confirmed?.ok || !confirmed.changed) {
        return NextResponse.json({ project: updated, both_confirmed: bothConfirmed });
      }

      log.info('project completion confirmed', { actor: userRole, bothConfirmed });
      if (bothConfirmed) captureServer('project_completed', user.id, { project_id: id, actor_role: userRole }, req);

      await logActivity(supabase, {
        projectId: id, actorUserId: user.id,
        type: bothConfirmed ? 'project_completed' : 'completion_confirmed',
        summary: bothConfirmed ? 'Both sides confirmed — project completed' : 'Confirmed completion',
        metadata: { bothConfirmed },
      });

      if (counterpartyId) {
        await notifyUser({
          userId: counterpartyId,
          type: 'project_stage',
          title: bothConfirmed
            ? `${projectLabel} is complete`
            : `${projectLabel}: completion confirmed`,
          body: bothConfirmed
            ? 'Both parties confirmed — the project is complete and reviews are open.'
            : 'The other party confirmed completion. Confirm on your side to finish.',
          link: projectLink,
          email: bothConfirmed
            ? {
                templateId: 'project_completed',
                dedupeKey: `project_completed:${id}`,
                data: {
                  recipientName,
                  partnerName: actorName,
                  projectName,
                  reviewUrl: projectLink,
                },
              }
            : {
                templateId: 'project_action_needed',
                dedupeKey: `completion_awaiting:${id}`,
                data: {
                  recipientName,
                  projectName,
                  stage: 'completed',
                  action: `${actorName} confirmed the project is finished. Confirm on your side to close it out and open reviews.`,
                  waitingSince: null,
                  dashboardUrl: projectLink,
                },
              },
        });
      }

      return NextResponse.json({ project: updated, both_confirmed: bothConfirmed });
    }

    // 2) Update stage progress details (notes, meeting_link, deliverables)
    if (action === 'update_stage') {
      const { stage_key, updates } = result.data;
      if (!stage_key || !updates) {
        return jsonError(400, 'stage_key and updates required');
      }

      if (!flow.stages.includes(stage_key)) {
        return jsonError(400, `Invalid stage key: ${stage_key}`);
      }

      // Allow-list, not a deny-list: stage_progress[stage_key] is also where
      // sign-off consent state lives (owner_signoff_at, creator_signoff_at,
      // skip_proposed_by, ...). A deny-list of just status/started_at/
      // completed_at left those forgeable — either party could write the
      // COUNTERPARTY's sign-off/skip-proposal into their own entry and then
      // satisfy the "both sides agreed" check alone. Only presentational
      // fields may be merged here.
      const ALLOWED_STAGE_FIELDS = ['notes', 'meeting_link', 'deliverables'] as const;
      const sanitizedUpdates = Object.fromEntries(
        Object.entries(updates as Record<string, unknown>).filter(([k]) =>
          (ALLOWED_STAGE_FIELDS as readonly string[]).includes(k),
        ),
      );
      if (Object.keys(sanitizedUpdates).length === 0) {
        return jsonError(400, 'No updatable fields provided.');
      }

      const stageProgress = (project.stage_progress || {}) as Record<string, any>;
      stageProgress[stage_key] = {
        ...(stageProgress[stage_key] || { status: 'current', started_at: new Date().toISOString() }),
        ...sanitizedUpdates,
      };

      const { data: updated, error: updateErr } = await supabase
        .from('campaign_projects')
        .update({
          stage_progress: stageProgress,
          updated_at: new Date().toISOString(),
        })
        .eq('id', id)
        .select()
        .single();

      if (updateErr) return jsonError(500, 'Failed to update stage progress', updateErr);
      return NextResponse.json({ project: updated });
    }

    // 3) Update project title / description / deliverables.
    //
    // These are exactly the fields the propose -> notify -> accept loop in
    // /api/projects/[id]/change-requests exists to protect: any change is
    // meant to be proposed, snapshotted against its previous value, and
    // notified to the other side before it takes effect. Editing them
    // directly here bypassed all of that — no consent, no notification, no
    // activity entry, and no length limit (change-requests caps these at
    // 4000 chars). The only safe direct edit is the proposer tidying up terms
    // nobody has accepted yet; once a project is active, this must go through
    // a change request instead.
    if (action === 'update_project') {
      const { data: statusForEdit } = await supabase
        .from('campaign_projects')
        .select('status, created_by_user_id')
        .eq('id', id)
        .maybeSingle();

      if (statusForEdit?.status !== 'pending_acceptance' || statusForEdit?.created_by_user_id !== user.id) {
        return jsonError(
          409,
          'Agreed terms can only be changed through a change request, so the other side can review it.',
        );
      }

      const EditableTermsSchema = z.object({
        title: z.string().trim().min(1).max(200).optional(),
        description: z.string().max(4000).optional(),
        deliverables: z.string().max(4000).optional(),
      });
      const termsResult = EditableTermsSchema.safeParse(result.data);
      if (!termsResult.success) {
        return NextResponse.json({ error: 'Validation failed', details: termsResult.error.format() }, { status: 400 });
      }
      const { title, description, deliverables } = termsResult.data;

      const updateData: any = { updated_at: new Date().toISOString() };
      if (title !== undefined) updateData.title = title;
      if (description !== undefined) updateData.description = description;
      if (deliverables !== undefined) updateData.deliverables = deliverables;

      const { data: updated, error: updateErr } = await supabase
        .from('campaign_projects')
        .update(updateData)
        .eq('id', id)
        .select()
        .single();

      if (updateErr) return jsonError(500, 'Failed to update project details', updateErr);

      await logActivity(supabase, {
        projectId: id, actorUserId: user.id, type: 'terms_edited',
        summary: 'Edited the proposed terms before they were accepted',
      });

      return NextResponse.json({ project: updated });
    }

    // 4) Cancellation flows — bilateral: one requests with a reason, the
    //
    // NOTE: these branches come AFTER the cancelled-status gate above, so
    // they will never see a cancelled project. The RPCs guard themselves
    // anyway (cannot_cancel_now / already_cancelled); this comment exists
    // so a future reader doesn't wonder why the gate is above and the
    // cancellation handlers are here.
    // OTHER side accepts or declines. Enforced again at the database level
    // (migration 089's extension of enforce_project_consent), so this route
    // is the friendly error path, not the only guard.
    if (action === 'request_cancellation') {
      if (!result.data.reason_category) {
        return jsonError(400, 'Choose a reason for the cancellation.');
      }

      const { data: rpcData, error: rpcErr } = await (supabase.rpc as any)(
        'request_project_cancellation',
        {
          p_project_id: Number(id),
          p_reason_category: result.data.reason_category,
          p_reason_text: result.data.note ?? null,
        },
      );

      if (rpcErr) {
        const known: Record<string, [number, string]> = {
          cannot_cancel_now: [409, 'Only an active project can be cancelled.'],
          cancellation_already_pending: [409, 'A cancellation request is already waiting on a response.'],
          invalid_reason_category: [400, 'Choose a reason from the list.'],
          reason_text_required: [400, "Add a note explaining what's changed."],
          not_a_participant: [403, 'You are not part of this project.'],
        };
        const hit = Object.entries(known).find(([k]) => rpcErr.message?.includes(k));
        if (hit) return jsonError(hit[1][0], hit[1][1]);
        return jsonError(500, 'Failed to request cancellation', rpcErr);
      }

      const reasonLabel = cancellationReasonLabel(result.data.reason_category);
      await logActivity(supabase, {
        projectId: id, actorUserId: user.id, type: 'cancellation_requested',
        summary: `Requested to cancel the project — ${reasonLabel}`,
        metadata: { reason_category: result.data.reason_category, reason_text: result.data.note ?? null },
      });
      if (counterpartyId) {
        await notifyUser({
          userId: counterpartyId,
          type: 'project_cancel',
          title: `${projectLabel}: cancellation requested`,
          body: `The ${userRole === 'business' ? 'brand' : 'creator'} asked to cancel this project — ${reasonLabel}. Open it to discuss or respond.`,
          link: projectLink,
          email: {
            // project_stage would wrongly read as forward progress.
            templateId: 'decision_outcome',
            dedupeKey: `cancel_requested:${id}:${user.id}`,
            data: {
              recipientName,
              actorName,
              subjectName: projectName,
              decision: 'Cancellation requested',
              note: reasonLabel,
              consequence:
                'Nothing is cancelled yet — the project stays open until you respond, and the record and any payments remain available either way.',
              ctaLabel: 'Open the project',
              dashboardUrl: projectLink,
            },
          },
        });
      }
      return NextResponse.json({ project: rpcData?.project ?? rpcData });
    }

    if (action === 'decline_cancellation') {
      const { data: rpcData, error: rpcErr } = await (supabase.rpc as any)(
        'decline_project_cancellation',
        { p_project_id: Number(id) },
      );
      if (rpcErr) {
        if (rpcErr.message?.includes('no_cancellation_requested')) {
          return jsonError(400, 'There is no pending cancellation request to decline.');
        }
        if (rpcErr.message?.includes('not_a_participant')) {
          return jsonError(403, 'You are not part of this project.');
        }
        return jsonError(500, 'Failed to decline cancellation', rpcErr);
      }

      // Same action either declines the OTHER side's request or withdraws
      // your own — the RPC doesn't distinguish, so neither does the summary.
      const wasRequester = rpcData?.was_requested_by === user.id;
      await logActivity(supabase, {
        projectId: id, actorUserId: user.id, type: 'cancellation_declined',
        summary: wasRequester ? 'Withdrew the cancellation request' : 'Declined the cancellation — project continues',
      });
      if (counterpartyId) {
        await notifyUser({
          userId: counterpartyId,
          type: 'project_cancel',
          title: wasRequester ? `${projectLabel}: cancellation withdrawn` : `${projectLabel}: cancellation declined`,
          body: wasRequester
            ? 'The cancellation request was withdrawn. The project continues.'
            : 'Your request to cancel this project was declined. The project continues.',
          link: projectLink,
          email: {
            templateId: 'decision_outcome',
            dedupeKey: `cancel_declined:${id}:${user.id}:${wasRequester ? 'withdrawn' : 'declined'}`,
            data: {
              recipientName,
              actorName,
              subjectName: projectName,
              decision: wasRequester ? 'Cancellation withdrawn' : 'Cancellation declined',
              note: null,
              consequence: wasRequester
                ? 'The project continues as normal — nothing changed.'
                : 'The project continues. Open it to talk it through.',
              ctaLabel: 'Open the project',
              dashboardUrl: projectLink,
            },
          },
        });
      }
      return NextResponse.json({ project: rpcData?.project ?? rpcData });
    }

    if (action === 'accept_cancellation') {
      // Cancelling is a STATE CHANGE, not a delete. The row, its payment
      // ledger, its activity timeline and its assets all survive — both sides
      // keep a read-only record of what was agreed and what was paid.
      const { data: cancelResult, error: cancelErr } = await (supabase.rpc as any)('cancel_project', {
        p_project_id: Number(id),
      });
      if (cancelErr) {
        const known: Record<string, [number, string]> = {
          no_cancellation_requested: [400, 'No active cancellation request found.'],
          requester_cannot_accept: [400, 'The other party has to accept the cancellation you requested.'],
          already_cancelled: [409, 'This project is already cancelled.'],
          cannot_cancel_completed: [409, 'A completed project cannot be cancelled.'],
          not_a_participant: [403, 'You are not part of this project.'],
        };
        const hit = Object.entries(known).find(([k]) => cancelErr.message?.includes(k));
        if (hit) return jsonError(hit[1][0], hit[1][1]);
        return jsonError(500, 'Failed to cancel the project', cancelErr);
      }

      log.info('project cancelled by mutual agreement', { actor: userRole });
      captureServer('project_cancelled', user.id, { project_id: id, actor_role: userRole }, req);
      await logActivity(supabase, {
        projectId: id, actorUserId: user.id, type: 'cancellation_accepted',
        summary: 'Both sides agreed to cancel the project',
      });

      const requesterId = cancelResult?.notify_user_id as string | undefined;
      if (requesterId) {
        await notifyUser({
          userId: requesterId,
          type: 'project_cancel',
          title: `${projectLabel} was cancelled`,
          body: 'Your cancellation request was accepted. The project is closed — the record and any payments stay available.',
          link: projectLink,
          email: {
            templateId: 'decision_outcome',
            dedupeKey: `cancel_accepted:${id}`,
            data: {
              recipientName: nameOf(names, requesterId),
              actorName,
              subjectName: projectName,
              decision: 'Project cancelled',
              note: null,
              consequence:
                'Your cancellation request was accepted and the project is now closed. Nothing was deleted — the record and any payments stay available on the project page.',
              ctaLabel: 'View the project',
              dashboardUrl: projectLink,
            },
          },
        });
      }

      return NextResponse.json({ ok: true, cancelled: true, project: cancelResult?.project ?? null });
    }

    if (action === 'delete_project') {
      // Unilateral — either participant, no counterparty confirmation, any
      // status. Nothing is actually removed (migration 103): this just moves
      // the row out of both participants' main list into Deleted Projects.
      const { data: rpcData, error: rpcErr } = await (supabase.rpc as any)('delete_project', {
        p_project_id: Number(id),
      });
      if (rpcErr) {
        const known: Record<string, [number, string]> = {
          already_deleted: [409, 'This project is already deleted.'],
          not_a_participant: [403, 'You are not part of this project.'],
        };
        const hit = Object.entries(known).find(([k]) => rpcErr.message?.includes(k));
        if (hit) return jsonError(hit[1][0], hit[1][1]);
        return jsonError(500, 'Failed to delete this project', rpcErr);
      }

      await logActivity(supabase, {
        projectId: id, actorUserId: user.id, type: 'project_deleted',
        summary: 'Removed this project from the active list',
      });
      if (counterpartyId) {
        await notifyUser({
          userId: counterpartyId,
          type: 'project_cancel',
          title: `${projectLabel} was deleted`,
          body: 'The other side removed this project from their list. It still exists and you can find it under Deleted Projects.',
          link: projectLink,
        });
      }

      return NextResponse.json({ ok: true, project: rpcData?.project ?? null });
    }

    if (action === 'restore_project') {
      const { data: rpcData, error: rpcErr } = await (supabase.rpc as any)('restore_project', {
        p_project_id: Number(id),
      });
      if (rpcErr) {
        const known: Record<string, [number, string]> = {
          not_deleted: [409, 'This project is not deleted.'],
          not_a_participant: [403, 'You are not part of this project.'],
        };
        const hit = Object.entries(known).find(([k]) => rpcErr.message?.includes(k));
        if (hit) return jsonError(hit[1][0], hit[1][1]);
        return jsonError(500, 'Failed to restore this project', rpcErr);
      }

      await logActivity(supabase, {
        projectId: id, actorUserId: user.id, type: 'project_restored',
        summary: 'Restored this project from Deleted Projects',
      });
      if (counterpartyId) {
        await notifyUser({
          userId: counterpartyId,
          type: 'project_cancel',
          title: `${projectLabel} was restored`,
          body: 'The other side restored this project — it is back on your active list.',
          link: projectLink,
        });
      }

      return NextResponse.json({ ok: true, project: rpcData?.project ?? null });
    }

    return jsonError(400, 'Unknown action');
  } catch (error: any) {
    return jsonError(500, 'Internal server error', error);
  }
}
