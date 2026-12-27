import { useEffect, useState } from 'react';
import { Linking, Pressable, View } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { Check, Clock, Paperclip, RefreshCw, ThumbsUp } from 'lucide-react-native';
import {
  STAGES,
  STAGE_ACTOR,
  STAGE_GUIDE,
  STAGE_FLOWS,
  flowOf,
  isMutualSignoffStage,
  isSkippableStage,
  stageSkipProposal,
  liveClaim,
  otherParticipant,
  paymentDue,
  type OutsidePaymentClaim,
  type Stage,
} from '@influnet/core';
import { useTheme, type Theme } from '@/lib/theme';
import { useSession } from '@/lib/session';
import { endpoints } from '@/lib/api';
import { useFetch } from '@/lib/use-fetch';
import { useProjectLive } from '@/lib/realtime';
import { humanizeStage, timeAgo } from '@/lib/format';
import { TILE_BG, stageArt } from '@/lib/topic-art';
import { ArtBanner } from '@/components/detail-screen';
import { PaymentStep } from '@/components/outside-payment';
import { AttentionPulse } from '@/components/attention-pulse';
import type { StageProgressEntry } from '@/components/stage-timeline';
import {
  Badge,
  Button,
  Card,
  ErrorState,
  Field,
  ScreenScroll,
  SkeletonCard,
  SlideToConfirm,
  StickyFooter,
  Txt,
} from '@/components/ui';

const roomy = { borderRadius: 24, padding: 18 };

/** A checklist row for a stage, from /api/projects/[id]/stage-items. */
interface StageItem {
  id: string;
  stage_key: string;
  label: string;
  owner_role: 'business' | 'creator' | 'both' | string;
  is_required: boolean;
  is_gate: boolean;
  done_at: string | null;
}

/** An update posted against a stage, from /api/projects/[id]/stage-entries. */
interface StageEntry {
  id: string;
  stage_key: string;
  author: { id: string; name: string | null } | null;
  body: string | null;
  link_url: string | null;
  file_name: string | null;
  created_at: string;
}

interface ProjectDetail {
  id: string;
  title: string;
  status: string;
  current_stage: string;
  flow_key?: string | null;
  is_barter?: boolean | null;
  budget?: number | string | null;
  advance_amount?: number | string | null;
  owner_user_id: string | null;
  counterparty_user_id: string | null;
  stage_progress: Record<string, StageProgressEntry> | null;
  /** Dual-confirm completion flags (migration 056). */
  owner_confirmed_complete?: boolean | null;
  counterparty_confirmed_complete?: boolean | null;
  owner?: { name?: string } | null;
  counterparty?: { name?: string } | null;
}

export default function StageScreen() {
  const t = useTheme();
  const { id, stage } = useLocalSearchParams<{ id: string; stage: string }>();
  const me = useSession((s) => s.profile?.id);

  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [itemBusyId, setItemBusyId] = useState<string | null>(null);
  const [itemError, setItemError] = useState<string | null>(null);

  // Posting an update. The stage feed was read-only here: a creator could see
  // what the other side had posted but had no way to reply in the stage where
  // the work actually lives — they had to go to the web app or fall back to
  // chat, which loses the link to the stage.
  //
  // Message and link only, no file picker: the web flow uploads to storage
  // first and posts the resulting URL, which needs an image/document picker
  // (a new native dependency) to do properly on mobile. Left out rather than
  // half-done — see the parity report.
  const [entryBody, setEntryBody] = useState('');
  const [entryLink, setEntryLink] = useState('');
  const [entryBusy, setEntryBusy] = useState(false);
  const [entryError, setEntryError] = useState<string | null>(null);

  /**
   * The stage's three sources at once: the project (for sign-off state), its
   * checklist items, and the updates posted against it. The web project-flow
   * shows all three; mobile was showing only the first, which is why a stage
   * looked like static instructions rather than a place work happens.
   *
   * Only the project is essential — a missing checklist or feed costs a card,
   * not the screen.
   */
  const { data, error, loading, refreshing, refresh, revalidate } = useFetch(
    async () => {
      const [projectRes, itemsRes, entriesRes] = await Promise.all([
        endpoints.getProject<{ project: ProjectDetail }>(id),
        endpoints.listStageItems<{ items: StageItem[] }>(id),
        endpoints.listStageEntries<{ entries: StageEntry[] }>(id),
      ]);

      if (!projectRes.ok || !projectRes.data) {
        return { ok: false, status: projectRes.status, error: projectRes.error, data: null };
      }

      return {
        ok: true,
        status: projectRes.status,
        error: null,
        data: {
          project: projectRes.data.project,
          items: itemsRes.ok ? itemsRes.data?.items ?? [] : [],
          entries: entriesRes.ok ? entriesRes.data?.entries ?? [] : [],
        },
      };
    },
    { cacheKey: `stage:${id}` }
  );

  // Live: the other side ticking a checklist item, posting a stage update or
  // signing off repaints this screen instead of waiting for a pull-to-refresh.
  // `revalidate`, not `refresh` — nobody asked for a spinner. All three of this
  // screen's sources move together here, which is why the whole composite
  // fetcher re-runs rather than a slice: it is one round trip either way.
  useProjectLive(id, revalidate);

  const project = data?.project;
  const stageItems = (data?.items ?? []).filter((item) => item.stage_key === stage);
  // Mirrors web's `requiredDone`: the server enforces this gate (409 with the
  // blocking labels), but the button should say so before you tap it.
  const requiredDone = stageItems.every((item) => !item.is_required || !!item.done_at);
  const stageEntries = (data?.entries ?? []).filter((entry) => entry.stage_key === stage);
  const stageKey = stage as Stage;
  const guide = STAGE_GUIDE[stageKey];

  if (!guide) {
    return <ErrorState message={`Unknown stage "${stage}".`} />;
  }

  const isOwner = project?.owner_user_id === me;
  const entry = project?.stage_progress?.[stageKey];
  // "Deleted account" when the other party's account is gone (migration 161).
  const partner =
    project
      ? otherParticipant(
          isOwner,
          project.owner_user_id,
          project.counterparty_user_id,
          project.owner,
          project.counterparty,
        ).name
      : 'them';

  const mySignoff = isOwner ? entry?.owner_signoff_at : entry?.creator_signoff_at;
  const theirSignoff = isOwner ? entry?.creator_signoff_at : entry?.owner_signoff_at;

  const flow = project ? flowOf(project) : STAGE_FLOWS.full;
  const finishedProject = project?.status === 'completed';
  const isCurrent = !finishedProject && project?.current_stage === stageKey;
  const isPast = project && flow ? flow.stages.indexOf(stageKey) < flow.stages.indexOf(project.current_stage) || finishedProject : false;
  const usesSignoff = isMutualSignoffStage(stageKey, flow);
  // For short flows, the payment stage is 'quick_payment'; for full, it is 'advance_payment' or 'final_payment'.
  const isPaymentStage = flow ?
    (flow.stages.includes('quick_payment') ? stageKey === 'quick_payment' : stageKey === 'advance_payment' || stageKey === 'final_payment') :
    stageKey === 'advance_payment' || stageKey === 'final_payment';

  // In-app Razorpay checkout is web-only for now (no React Native SDK in this
  // project, and this app has a real history of native-dependency crashes —
  // see the RNWorklets note). "Pay on web" opens the same project in the
  // browser so a business managing things from their phone can still complete
  // the payment stage; it isn't a permanent design, just the honest stopgap.
  //
  const { data: paymentConfig, revalidate: revalidatePayments } = useFetch(
    () => endpoints.listProjectPayments<{ configured: boolean; settled?: number; claims?: OutsidePaymentClaim[] }>(id),
    { cacheKey: `project-payments:${id}` }
  );
  const paymentsConfigured = !!paymentConfig?.configured;
  useProjectLive(id, revalidatePayments);
  // "I paid another way" (migration 230): the creator's confirmation opens the step.
  const claim = liveClaim(paymentConfig?.claims, stageKey);

  // That GET also settles a payment Razorpay captured whose webhook never
  // arrived (the server asks Razorpay directly). It runs alongside the
  // checklist read, so when it settled something the checklist is stale.
  const settledNow = paymentConfig?.settled ?? 0;
  useEffect(() => {
    if (settledNow > 0) revalidate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settledNow]);

  // Completion is its own control, not a sign-off (NON_SIGNOFF_STAGES).
  // On the full flow, 'final_payment' is non-signoff and requires dual-confirm
  // completion. Short flows use bilateral sign-off on every stage.
  const isCompletionStage = stageKey === 'final_payment';

  // The review fork. `sent_for_review` is in NON_SIGNOFF_STAGES, so it is
  // neither a sign-off stage nor the completion stage — which is exactly how it
  // used to fall through both footer branches and render NOTHING. A project run
  // from the phone reached stage 8 of 12 and stopped dead: the brand had no way
  // to approve the draft or send it back. Same shape of bug as the completion
  // branch above, one stage earlier.
  //
  // This is the only stage with two forward exits, so it uses `advance` with an
  // explicit stage_key rather than sign-off — mirroring the web action zone.
  const isReviewFork = stageKey === 'sent_for_review';

  // The rework stage. One-sided by design: the brand already decided when it
  // asked for changes, so this is the creator resubmitting, and the brand's next
  // say is the re-review it goes back to.
  const isResubmit = stageKey === 'revisions';

  const stageActor = flow.actor[stageKey] || STAGE_ACTOR[stageKey as Stage];
  const myRoleKey: 'business' | 'creator' = isOwner ? 'business' : 'creator';
  const iAmActor = stageActor === 'either' || stageActor === myRoleKey;
  const iAmReviewer = iAmActor;
  const iConfirmedCompletion = isOwner
    ? !!project?.owner_confirmed_complete
    : !!project?.counterparty_confirmed_complete;
  const theyConfirmedCompletion = isOwner
    ? !!project?.counterparty_confirmed_complete
    : !!project?.owner_confirmed_complete;

  const skipProposal = stageSkipProposal(project?.stage_progress, stageKey);
  const iProposedSkip = !!skipProposal && skipProposal.by === me;
  const theyProposedSkip = !!skipProposal && !iProposedSkip;

  // My side's instructions come first — this screen is about what I do next.
  const myTasks = isOwner ? guide.brand : guide.creator;
  const theirTasks = isOwner ? guide.creator : guide.brand;

  const myRole: 'business' | 'creator' = isOwner ? 'business' : 'creator';

  // The one checklist row to draw the eye to: the first required item still
  // open that this person can tick. People didn't realise the rows are tappable.
  const paymentItem = isPaymentStage ? stageItems.find((i) => i.is_gate) : undefined;
  const awaitingPayment = isCurrent && project?.status === 'active' && paymentsConfigured && !project?.is_barter
    && !!paymentItem && !paymentItem.done_at;
  const nextItemId = isCurrent && project?.status === 'active'
    ? stageItems.find((i) =>
        i.is_required && !i.done_at && (i.owner_role === 'both' || i.owner_role === myRole)
        && !(i.is_gate && isPaymentStage && paymentsConfigured))?.id
    : undefined;

  async function toggleItem(item: StageItem) {
    setItemBusyId(item.id);
    setItemError(null);

    const res = await endpoints.updateStageItem(id, { item_id: item.id, done: !item.done_at });
    setItemBusyId(null);

    if (!res.ok) {
      setItemError(res.error);
      return;
    }
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    refresh();
  }

  /** Post an update against this stage — a message, a link, or both. */
  async function postEntry() {
    const body = entryBody.trim();
    const link = entryLink.trim();
    if (!body && !link) {
      setEntryError('Add a message or a link.');
      return;
    }
    // The route requires a full URL (Zod .url()); accept a bare host and
    // normalise rather than bouncing it back with a validation error.
    const normalisedLink = link && !/^https?:\/\//i.test(link) ? `https://${link}` : link;

    setEntryBusy(true);
    setEntryError(null);

    const res = await endpoints.createStageEntry(id, {
      stage_key: stage,
      body: body || undefined,
      link_url: normalisedLink || undefined,
    });
    setEntryBusy(false);

    if (!res.ok) {
      setEntryError(res.error);
      return;
    }
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setEntryBody('');
    setEntryLink('');
    refresh();
  }

  async function act(
    action:
      | 'signoff'
      | 'revoke_signoff'
      | 'propose_skip'
      | 'confirm_skip'
      | 'cancel_skip'
      | 'confirm_completion'
      | 'advance',
    /**
     * Only the review fork passes this. Every other action operates on the
     * project's CURRENT stage server-side, so the target is implicit; `advance`
     * is the one action with two possible exits (back for revisions, or on to
     * final approval) and has to name which. The key is `stage_key` — that is
     * what PatchProjectActionSchema reads; the `stage` field below is ignored
     * by the server and kept only because every existing call sends it.
     */
    stageTarget?: 'revisions' | 'final_approval'
  ) {
    setBusy(true);
    setActionError(null);

    const res = await endpoints.updateProject(id, {
      action,
      stage: stageKey,
      ...(stageTarget ? { stage_key: stageTarget } : {}),
    });
    setBusy(false);

    if (!res.ok) {
      setActionError(res.error);
      return;
    }
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    refresh();
  }

  return (
    <View style={{ flex: 1, backgroundColor: t.color.surfaceCard }}>
      {flow && flow.stages.includes(stageKey) ? (
        <Stack.Screen options={{ title: `Stage ${flow.stages.indexOf(stageKey) + 1} of ${flow.stages.length}` }} />
      ) : null}
      <ScreenScroll refreshing={refreshing} onRefresh={refresh}>
        {loading ? (
          <SkeletonCard />
        ) : error ? (
          <ErrorState message={error} onRetry={refresh} />
        ) : (
          <>
            <ArtBanner art={stageArt(stageKey)} height={156} />
            <View style={{ gap: 6, paddingVertical: t.spacing.sm }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.sm }}>
                <Txt variant="title1" style={{ flex: 1 }}>
                  {humanizeStage(stageKey)}
                </Txt>
                {isPast ? (
                  <Badge label="Done" tone="ok" />
                ) : isCurrent ? (
                  <Badge label="Now" tone="brand" />
                ) : (
                  <Badge label="Upcoming" tone="neutral" />
                )}
              </View>
              <Txt variant="body" tone="soft">
                {guide.summary}
              </Txt>
            </View>

            {/* The one-line answer to "what do I do right now?" — the guidance
                below is reference; this is the instruction. */}
            {project ? (() => {
              const done = project.status === 'completed' || isPast;
              const openItems = stageItems.filter((i) => i.is_required && !i.done_at).length;
              const line = done
                ? 'This step is finished. Nothing more to do here.'
                : !isCurrent
                  ? 'Not started yet — you will be asked to act when the project reaches this step.'
                  : awaitingPayment
                    ? claim?.status === 'pending'
                      ? isOwner ? `Waiting for ${partner} to confirm your payment.` : 'Check your account, then confirm the payment.'
                      : isOwner ? 'Make the payment to move on.' : `Waiting for ${partner} to pay.`
                  : usesSignoff && mySignoff && !theirSignoff
                    ? `You have signed off. Waiting for ${partner} to confirm.`
                    : usesSignoff && theirSignoff && !mySignoff
                      ? `${partner} has signed off. Your confirmation moves the project on.`
                      : openItems > 0
                        ? `Tick the ${openItems} required checklist item${openItems === 1 ? '' : 's'}, then sign off.`
                        : usesSignoff
                          ? 'Everything is ready — sign off to move on.'
                          : (myTasks[0] ?? 'Follow the steps below.');
              return (
                <View
                  style={{
                    backgroundColor: TILE_BG,
                    borderRadius: 24,
                    padding: 18,
                    gap: 4,
                  }}
                >
                  <Txt variant="footnote" style={{ fontWeight: '700', color: done ? t.color.contentMuted : t.color.brand }}>
                    {done ? 'Completed' : 'Next step'}
                  </Txt>
                  <Txt variant="bodyStrong" style={{ fontSize: 16 }}>
                    {line}
                  </Txt>
                </View>
              );
            })() : null}

            {/* In-app checkout is web-only for now — see the note by isPaymentStage. */}
            {awaitingPayment || (isPaymentStage && claim?.status === 'confirmed') ? (
              <PaymentStep
                projectId={id}
                stage={stageKey}
                due={paymentDue(stageKey, project ?? {})}
                isOwner={isOwner}
                partner={partner}
                claim={claim}
                onChanged={() => {
                  revalidatePayments();
                  revalidate();
                }}
              />
            ) : null}

            {stageItems.length > 0 ? (
              <Card style={{ ...roomy, gap: t.spacing.md }}>
                <Txt variant="title3">
                  Checklist
                </Txt>

                {stageItems.map((item) => {
                  // Mirrors the server's owner_role gate (stage-items/route.ts)
                  // so a row that can't actually be toggled doesn't invite a tap.
                  const mine = item.owner_role === 'both' || item.owner_role === myRole;
                  const rowBusy = itemBusyId === item.id;
                  // Mirrors web's paymentLocked (dashboard/projects/[id]/page.tsx):
                  // a payment gate only opens itself, via the webhook confirming
                  // a real Razorpay capture — manually ticking it here would
                  // mark a project paid that never was.
                  const paymentLocked = item.is_gate && isPaymentStage && paymentsConfigured && !item.done_at;
                  const canToggle = mine && !paymentLocked;

                  return (
                    <View key={item.id} style={{ gap: t.spacing.sm }}>
                      <Pressable
                        disabled={!canToggle || rowBusy}
                        onPress={() => toggleItem(item)}
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: !!item.done_at, disabled: !canToggle }}
                        style={({ pressed }) => ({
                          flexDirection: 'row',
                          alignItems: 'flex-start',
                          gap: t.spacing.sm,
                          opacity: rowBusy ? 0.5 : pressed && canToggle ? 0.7 : 1,
                        })}
                      >
                        <View style={{ width: 26, height: 26 }}>
                          {item.id === nextItemId ? <AttentionPulse color={t.color.brand} radius={13} /> : null}
                          <View
                            style={{
                              width: 26,
                              height: 26,
                              borderRadius: 13,
                              alignItems: 'center',
                              justifyContent: 'center',
                              backgroundColor: item.done_at ? t.color.content : t.color.surfaceCard,
                              borderWidth: item.done_at ? 0 : item.id === nextItemId ? 2 : 1.5,
                              borderColor: item.id === nextItemId ? t.color.brand : t.color.hairlineStrong,
                            }}
                          >
                            {item.done_at ? <Check size={14} color={t.color.white} strokeWidth={3} /> : null}
                          </View>
                        </View>
                        <View style={{ flex: 1, gap: 3, paddingTop: 2 }}>
                          <Txt variant="callout" tone={item.done_at ? 'muted' : 'default'}>
                            {item.label}
                          </Txt>
                          {item.id === nextItemId ? (
                            <Txt variant="caption" tone="brand" style={{ fontWeight: '700' }}>Tap to tick</Txt>
                          ) : null}
                          {item.is_gate || !item.is_required || !mine ? (
                            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.spacing.xs }}>
                              {item.is_gate ? <Badge label="Required to move on" tone="neutral" /> : null}
                              {!item.is_required ? <Badge label="Optional" tone="neutral" /> : null}
                              {!mine ? (
                                <Badge label={`${item.owner_role === 'business' ? 'Brand' : 'Creator'} marks this`} tone="neutral" />
                              ) : null}
                            </View>
                          ) : null}
                          {paymentLocked ? (
                            <Txt variant="caption" tone="muted">
                              Opens once the payment is confirmed.
                            </Txt>
                          ) : null}
                        </View>
                      </Pressable>
                    </View>
                  );
                })}

                {itemError ? (
                  <Txt variant="footnote" tone="danger">
                    {itemError}
                  </Txt>
                ) : null}
              </Card>
            ) : null}

            {usesSignoff ? (
              <Card style={{ ...roomy, gap: t.spacing.md }}>
                <Txt variant="title3">
                  Sign-off
                </Txt>

                {[
                  { who: 'You', at: mySignoff },
                  { who: partner, at: theirSignoff },
                ].map((p) => (
                  <View
                    key={p.who}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.sm }}
                  >
                    {p.at ? (
                      <Check size={16} color={t.color.ok} />
                    ) : (
                      <Clock size={16} color={t.color.contentMuted} />
                    )}
                    <Txt variant="callout" tone={p.at ? 'default' : 'muted'} style={{ flex: 1 }}>
                      {p.who}
                    </Txt>
                    <Txt variant="footnote" tone={p.at ? 'ok' : 'muted'}>
                      {p.at ? `Confirmed ${timeAgo(p.at)}` : 'Not yet'}
                    </Txt>
                  </View>
                ))}

                <Txt variant="footnote" tone="muted">
                  This stage moves on once you both confirm.
                </Txt>
              </Card>
            ) : isReviewFork ? (
              <Card style={roomy}>
                <Txt variant="footnote" tone="muted">
                  {iAmReviewer
                    ? 'This stage doesn’t use a two-sided confirmation — it’s a decision. Send the draft back for changes, or approve it to move on.'
                    : `This stage is ${partner}’s call: they either request revisions or approve the draft.`}
                </Txt>
              </Card>
            ) : isResubmit ? (
              <Card style={roomy}>
                <Txt variant="footnote" tone="muted">
                  {iAmActor
                    ? 'No confirmation needed here — the changes were already asked for. Make them, then send the draft back for review.'
                    : `${partner} is making the changes you asked for. It comes back to you for review once they resubmit.`}
                </Txt>
              </Card>
            ) : (
              <Card style={roomy}>
                <Txt variant="footnote" tone="muted">
                  This stage has its own controls rather than a two-sided
                  confirmation — handle it from the project chat.
                </Txt>
              </Card>
            )}

            <Card style={{ ...roomy, gap: t.spacing.sm }}>
              <Txt variant="title3">
                What you do
              </Txt>
              {myTasks.map((task) => (
                <View key={task} style={{ flexDirection: 'row', gap: t.spacing.sm }}>
                  <Txt variant="callout" tone="muted">
                    ·
                  </Txt>
                  <Txt variant="callout" tone="soft" style={{ flex: 1 }}>
                    {task}
                  </Txt>
                </View>
              ))}
            </Card>

            <Card style={{ ...roomy, gap: t.spacing.sm }}>
              <Txt variant="title3">
                What {partner} does
              </Txt>
              {theirTasks.map((task) => (
                <View key={task} style={{ flexDirection: 'row', gap: t.spacing.sm }}>
                  <Txt variant="callout" tone="muted">
                    ·
                  </Txt>
                  <Txt variant="callout" tone="muted" style={{ flex: 1 }}>
                    {task}
                  </Txt>
                </View>
              ))}
            </Card>

            <Card style={{ ...roomy, gap: t.spacing.lg }}>
              <Txt variant="title3">
                Updates
              </Txt>

              {stageEntries.length === 0 ? (
                <Txt variant="footnote" tone="muted">
                  Nothing posted against this stage yet. Share progress, a draft link or a
                  question — it stays attached to this step rather than getting lost in chat.
                </Txt>
              ) : null}

              {stageEntries.map((entry) => (
                  <View key={entry.id} style={{ gap: 5 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.spacing.sm }}>
                      <Txt variant="footnote" style={{ fontWeight: '600' }}>
                        {entry.author?.name ?? 'Someone'}
                      </Txt>
                      <Txt variant="caption" tone="muted">
                        {timeAgo(entry.created_at)}
                      </Txt>
                    </View>

                    {entry.body ? (
                      <Txt variant="callout" tone="soft">
                        {entry.body}
                      </Txt>
                    ) : null}

                    {entry.link_url ? (
                      <Txt
                        variant="footnote"
                        tone="brand"
                        numberOfLines={1}
                        onPress={() => void Linking.openURL(entry.link_url!)}
                      >
                        {entry.link_url}
                      </Txt>
                    ) : null}

                    {entry.file_name ? (
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <Paperclip size={13} color={t.color.contentMuted} />
                        {/* The API returns a storage path, not a signed URL, so
                            there is nothing safe to open from here. */}
                        <Txt variant="footnote" tone="muted" numberOfLines={1} style={{ flex: 1 }}>
                          {entry.file_name}
                        </Txt>
                      </View>
                    ) : null}
                  </View>
                ))}

                {/* Frozen records stay readable but must not accept new posts. */}
                {project?.status === 'active' ? (
                  <View style={{ gap: t.spacing.sm, borderTopWidth: 1, borderTopColor: t.color.hairline, paddingTop: t.spacing.md }}>
                    <Field
                      label="Post an update"
                      placeholder="Where things stand, or what you need from them…"
                      value={entryBody}
                      onChangeText={(v) => {
                        setEntryBody(v);
                        if (entryError) setEntryError(null);
                      }}
                      multiline
                    />
                    <Field
                      label="Link (optional)"
                      placeholder="drive.google.com/…"
                      value={entryLink}
                      onChangeText={(v) => {
                        setEntryLink(v);
                        if (entryError) setEntryError(null);
                      }}
                      autoCapitalize="none"
                      autoCorrect={false}
                      hint="A draft, a folder, a reference — anything they need to open."
                    />
                    {entryError ? (
                      <Txt variant="footnote" tone="danger">
                        {entryError}
                      </Txt>
                    ) : null}
                    <Button
                      label="Post update"
                      variant="secondary"
                      size="md"
                      onPress={postEntry}
                      disabled={entryBusy || (!entryBody.trim() && !entryLink.trim())}
                      loading={entryBusy}
                    />
                  </View>
                ) : null}
              </Card>

            {actionError ? (
              <Card style={{ backgroundColor: t.color.dangerSoft, borderColor: t.color.danger }}>
                <Txt variant="footnote" tone="danger">
                  {actionError}
                </Txt>
              </Card>
            ) : null}
          </>
        )}
      </ScreenScroll>

      {isCurrent && isCompletionStage ? (
        <StickyFooter>
          {iConfirmedCompletion ? (
            <Txt variant="footnote" tone="muted" center>
              {theyConfirmedCompletion
                ? 'Both sides confirmed — this project is complete.'
                : `You've confirmed completion. Waiting for ${partner}.`}
            </Txt>
          ) : (
            <>
              <Txt variant="footnote" tone="muted" center>
                {theyConfirmedCompletion
                  ? `${partner} has confirmed the project is done.`
                  : 'Confirm once the final payment has settled and the work is delivered.'}
              </Txt>
              <Button
                label="Confirm completion"
                onPress={() => act('confirm_completion')}
                loading={busy}
              />
            </>
          )}
        </StickyFooter>
      ) : isCurrent && isReviewFork ? (
        <StickyFooter>
          {iAmReviewer ? (
            <>
              <Txt variant="footnote" tone="muted" center>
                {requiredDone
                  ? 'Review the draft — send it back for changes, or approve it to move on.'
                  : 'Finish the required steps above before deciding.'}
              </Txt>
              <Button
                label="Approve draft"
                icon={<ThumbsUp size={16} color={t.color.white} />}
                onPress={() => act('advance', 'final_approval')}
                disabled={!requiredDone}
                loading={busy}
              />
              <Button
                label="Request revisions"
                icon={<RefreshCw size={16} color={t.color.content} />}
                variant="secondary"
                onPress={() => act('advance', 'revisions')}
                disabled={!requiredDone}
                loading={busy}
              />
            </>
          ) : (
            <Txt variant="footnote" tone="muted" center>
              Waiting for {partner} to review the draft.
            </Txt>
          )}
        </StickyFooter>
      ) : isCurrent && isResubmit ? (
        <StickyFooter>
          {iAmActor ? (
            <>
              <Txt variant="footnote" tone="muted" center>
                {requiredDone
                  ? 'Send the updated draft back for review.'
                  : 'Mark the requested changes done above first.'}
              </Txt>
              <Button
                label="Resubmit for review"
                icon={<RefreshCw size={16} color={t.color.white} />}
                onPress={() => act('advance')}
                disabled={!requiredDone}
                loading={busy}
              />
            </>
          ) : (
            <Txt variant="footnote" tone="muted" center>
              Waiting for {partner} to resubmit the draft.
            </Txt>
          )}
        </StickyFooter>
      ) : isCurrent && usesSignoff ? (
        <StickyFooter>
          {theyProposedSkip ? (
            <>
              <Txt variant="footnote" tone="muted" center>
                {partner} suggested skipping this stage.
              </Txt>
              <Button label="Confirm skip" onPress={() => act('confirm_skip')} loading={busy} />
              <Button
                label="Keep this stage"
                variant="secondary"
                onPress={() => act('cancel_skip')}
                loading={busy}
              />
            </>
          ) : iProposedSkip ? (
            <>
              <Txt variant="footnote" tone="muted" center>
                Waiting for {partner} to confirm the skip.
              </Txt>
              <Button
                label="Cancel skip proposal"
                variant="secondary"
                onPress={() => act('cancel_skip')}
                loading={busy}
              />
            </>
          ) : mySignoff ? (
            <>
              <Txt variant="footnote" tone="muted" center>
                {theirSignoff
                  ? 'Both confirmed — this stage is ready to move.'
                  : `Waiting for ${partner} to confirm.`}
              </Txt>
              <Button
                label="Undo my confirmation"
                variant="secondary"
                onPress={() => act('revoke_signoff')}
                loading={busy}
              />
            </>
          ) : (
            <>
              {/* A drag, not a tap: this binds both sides to the stage. */}
              {!requiredDone ? (
                <Txt variant="footnote" tone="muted" center>
                  Finish the required checklist items above first.
                </Txt>
              ) : null}
              <SlideToConfirm label="Slide to confirm this stage" onConfirm={() => act('signoff')} busy={busy} disabled={!requiredDone} />
              {isSkippableStage(stageKey, flow) ? (
                <Button
                  label="Propose skipping this stage"
                  variant="ghost"
                  onPress={() => act('propose_skip')}
                  loading={busy}
                />
              ) : null}
            </>
          )}
        </StickyFooter>
      ) : null}
    </View>
  );
}
