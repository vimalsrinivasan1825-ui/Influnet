/**
 * One project: the four steps, the one thing to do now, the deal, and the road
 * from start to finish. Everything rare is behind the three dots. Whose turn it
 * is and what the button does come from projectMoment() in packages/core.
 *
 * Every Sheet is a SIBLING of the scroller, never a child of it: nested in a
 * ScrollView they flashed open on load with nothing pressed.
 */
import { useEffect, useRef, useState } from 'react';
import { Alert, Pressable, View, type ScrollView } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChevronLeft, ChevronRight, EllipsisVertical, MessageCircle } from 'lucide-react-native';
import { liveClaim, projectMoment, projectPath, projectSide, type OutsidePaymentClaim } from '@influnet/core';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/lib/session';
import { endpoints } from '@/lib/api';
import { useFetch } from '@/lib/use-fetch';
import { useProjectLive } from '@/lib/realtime';
import { formatCurrency } from '@/lib/format';
import { partnerOf, type ProjectEntry, type ProjectRow } from '@/lib/project-view';
import { RoundButton } from '@/components/detail-screen';
import { LinkRow, NowCard, PathList, StepRail } from '@/components/project-now';
import { EntryContent, PaymentProof, useProjectJob } from '@/components/project-job';
import { ProjectMore } from '@/components/project-more';
import { ProjectReviews } from '@/components/project-reviews';
import { PortfolioPrompt } from '@/components/portfolio-prompt';
import { Button, ErrorState, ScreenScroll, SectionLabel, SkeletonCard, Txt, type SheetRef } from '@/components/ui';

/** What the creator handed in for the step on screen, newest first. */
const HANDED_IN: Record<string, string[]> = {
  content_planning: ['content_planning', 'content_confirmation'],
  content_confirmation: ['content_planning', 'content_confirmation'],
  sent_for_review: ['sent_for_review', 'editing_in_progress'],
  final_approval: ['sent_for_review', 'editing_in_progress'],
  quick_delivery: ['quick_delivery'],
};

export default function ProjectScreen() {
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const me = useSession((s) => s.profile?.id);
  const scroller = useRef<ScrollView>(null);
  const menu = useRef<SheetRef>(null);
  const reviewsAt = useRef(0);
  const [opening, setOpening] = useState(false);

  const { data, error, loading, refreshing, refresh, revalidate } = useFetch(
    () => endpoints.getProject<{ project: ProjectRow; other_party?: { username?: string | null } }>(id),
    { cacheKey: `project:${id}` },
  );
  const { data: feed, revalidate: reloadFeed } = useFetch(
    () => endpoints.listStageEntries<{ entries: ProjectEntry[] }>(id),
    { cacheKey: `project-entries:${id}` },
  );
  // Reading this also settles a payment Razorpay took whose webhook never came.
  const { data: money, revalidate: reloadMoney } = useFetch(
    () => endpoints.listProjectPayments<{ settled?: number; claims?: OutsidePaymentClaim[] }>(id),
    { cacheKey: `project-payments:${id}` },
  );
  const reload = () => { revalidate(); reloadFeed(); reloadMoney(); };
  useProjectLive(id, reload);

  const settled = money?.settled ?? 0;
  useEffect(() => {
    if (settled > 0) revalidate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settled]);

  const project = data?.project;
  const partner = project ? partnerOf(project, me) : null;
  const username = data?.other_party?.username;
  const brand = project ? projectSide(project, me) === 'business' : false;
  const claim = project ? liveClaim(money?.claims, project.current_stage) : null;

  const job = useProjectJob({
    project, me, claim, partner: partner?.short ?? 'them', onChanged: reload,
    onRate: () => scroller.current?.scrollTo({ y: reviewsAt.current, animated: true }),
  });

  const back = () => (router.canGoBack() ? router.back() : router.replace('/projects'));

  if (!project || !partner) {
    return (
      <View style={{ flex: 1, backgroundColor: t.color.surfaceCard, paddingTop: insets.top + 6 }}>
        <View style={{ paddingHorizontal: 16, paddingBottom: 12 }}>
          <RoundButton label="Back" onPress={back}><ChevronLeft size={22} color={t.color.content} /></RoundButton>
        </View>
        <ScreenScroll>{loading ? <><SkeletonCard /><SkeletonCard /></> : <ErrorState message={error ?? 'Could not load this project.'} onRetry={refresh} />}</ScreenScroll>
      </View>
    );
  }

  const openProfile = username && !partner.deleted
    ? () => router.push(brand ? { pathname: '/creator/[username]', params: { username } } : { pathname: '/business/[username]', params: { username } })
    : undefined;

  async function message() {
    if (!partner?.id) return;
    setOpening(true);
    const res = await endpoints.createConversation<{ conversation: { id: string } }>({ other_user_id: partner.id });
    setOpening(false);
    const chat = res.ok ? res.data?.conversation?.id : null;
    if (chat) router.push({ pathname: '/conversations/[id]', params: { id: chat, name: partner.name } });
    else Alert.alert('Could not open the chat', res.error ?? 'Please try again.');
  }

  const moment = projectMoment(project, me, partner.short);
  const path = projectPath(project);
  const finished = project.status === 'completed';
  const closed = project.status !== 'active';
  const label = moment.turn === 'you' ? 'Your turn' : moment.turn === 'them' ? `Waiting for ${partner.short}` : finished ? 'Finished' : 'Closed';

  const doneAt = (stage: string) => (project.stage_progress?.[stage] as { status?: string } | undefined)?.status === 'completed';
  const paid = doneAt('final_payment') || doneAt('quick_payment') ? Number(project.budget || 0)
    : doneAt('advance_payment') ? Number(project.advance_amount || project.budget || 0) : 0;

  // The plan or the draft itself sits on the card that asks about it.
  const stages = HANDED_IN[project.current_stage] ?? [];
  const work = closed || project.cancel_requested_by || project.now?.fix ? undefined
    : [...(feed?.entries ?? [])].reverse().find((e) => stages.includes(e.stage_key) && e.author?.id === project.counterparty_user_id && (e.body || e.link_url || e.file_url));
  const judging = moment.primary?.act === 'approve_plan' || moment.primary?.act === 'approve_draft' || moment.primary?.act === 'approve_work' || moment.primary?.act === 'approve_final';
  const asked = moment.primary?.act === 'confirm_payment' && claim ? claim : null;

  const facts = [
    project.is_barter ? null : { label: brand ? 'You pay' : 'You get', value: project.budget ? formatCurrency(Number(project.budget)) : 'Not set' },
    project.deliverables?.trim() ? { label: brand ? 'You get' : 'You make', value: project.deliverables.trim(), wide: true } : null,
    project.due_date ? { label: 'Due', value: new Date(`${project.due_date.slice(0, 10)}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) } : null,
  ].filter((f) => f !== null);

  return (
    <View style={{ flex: 1, backgroundColor: t.color.surfaceCard }}>
      <View style={{ paddingTop: insets.top + 6, paddingBottom: 10, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <RoundButton label="Back" onPress={back}><ChevronLeft size={22} color={t.color.content} /></RoundButton>
        <Pressable
          onPress={openProfile}
          disabled={!openProfile}
          accessibilityRole={openProfile ? 'button' : 'header'}
          accessibilityLabel={openProfile ? `${project.title}. See ${partner.name}'s profile` : project.title}
          style={({ pressed }) => ({ flex: 1, minWidth: 0, minHeight: 44, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}
        >
          <Txt variant="bodyStrong" numberOfLines={1} style={{ fontWeight: '800' }}>{project.title}</Txt>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2, maxWidth: '100%' }}>
            <Txt variant="footnote" tone="muted" numberOfLines={1} style={{ flexShrink: 1 }}>with {partner.name}</Txt>
            {openProfile ? <ChevronRight size={14} color={t.color.contentMuted} /> : null}
          </View>
        </Pressable>
        <RoundButton label="More options" onPress={() => menu.current?.expand()}><EllipsisVertical size={20} color={t.color.content} /></RoundButton>
      </View>

      <ScreenScroll scroller={scroller} refreshing={refreshing} onRefresh={() => { refresh(); reloadFeed(); reloadMoney(); }} contentContainerStyle={{ gap: t.spacing.lg, paddingBottom: t.spacing.xl }}>
        {path.step >= 0 && project.status !== 'cancelled' ? <StepRail path={path} /> : null}

        <NowCard moment={moment} label={label} busy={job.busy} error={job.error} onAct={job.act}>
          {asked ? <PaymentProof claim={asked} tone={t.color.white} /> : null}
          {judging && work ? <EntryContent entry={work} onCard /> : null}
          {judging && !work && moment.primary?.act !== 'approve_final' ? (
            <Txt variant="footnote" style={{ color: t.color.white }}>Nothing was added here. It may be in your chat with {partner.short}.</Txt>
          ) : null}
        </NowCard>

        {facts.length > 0 ? (
          <View style={{ flexDirection: 'row', borderRadius: 24, backgroundColor: t.color.surface, paddingVertical: 14, paddingHorizontal: 6 }}>
            {facts.map((f, i) => (
              <View key={f.label} style={{ flex: 'wide' in f ? 1 : undefined, flexShrink: 1, paddingHorizontal: 10, gap: 1, borderLeftWidth: i ? 1 : 0, borderLeftColor: t.color.hairlineStrong }}>
                <Txt variant="footnote" tone="muted" style={{ fontWeight: '600' }}>{f.label}</Txt>
                <Txt variant="bodyStrong" numberOfLines={3} style={{ fontWeight: '800' }}>{f.value}</Txt>
              </View>
            ))}
          </View>
        ) : null}
        {project.description?.trim() ? <Txt variant="callout" tone="soft">{project.description.trim()}</Txt> : null}

        {finished && !brand ? <PortfolioPrompt projectId={id} title={project.title} brand={partner.name} /> : null}
        {finished ? (
          <View onLayout={(e) => { reviewsAt.current = e.nativeEvent.layout.y; }} style={{ gap: t.spacing.md }}>
            <ProjectReviews projectId={id} partner={partner.short} />
          </View>
        ) : null}

        <View style={{ gap: 4 }}>
          <SectionLabel>From start to finish</SectionLabel>
          <PathList path={path} onOpen={(stages) => router.push({
            pathname: '/projects/[id]/stage/[stage]',
            params: { id, stage: stages.includes(project.current_stage) ? project.current_stage : stages[0] },
          })} />
        </View>
        <LinkRow title="Files and receipts" onPress={() => router.push({ pathname: '/projects/[id]/files', params: { id } })} />
      </ScreenScroll>

      {partner.id && !partner.deleted ? (
        <View style={{ paddingHorizontal: t.spacing.screen, paddingTop: 10, paddingBottom: insets.bottom + 10, backgroundColor: t.color.surfaceCard }}>
          <Button label={`Message ${partner.short.length > 22 ? 'the brand' : partner.short}`} icon={<MessageCircle size={19} color={t.color.surfaceCard} />} loading={opening} onPress={message} />
        </View>
      ) : null}

      {job.sheets}
      <ProjectMore menu={menu} project={project} me={me} partner={partner} paid={paid} onProfile={openProfile} onChanged={reload} />
    </View>
  );
}
