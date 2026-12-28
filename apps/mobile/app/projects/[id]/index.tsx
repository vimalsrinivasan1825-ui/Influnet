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
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, EllipsisVertical, MessageCircle } from 'lucide-react-native';
import { isJudging, liveClaim, paidSoFar, projectMoment, projectPath, projectSide, workOnShow, type OutsidePaymentClaim } from '@influnet/core';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/lib/session';
import { endpoints } from '@/lib/api';
import { useFetch } from '@/lib/use-fetch';
import { useProjectLive } from '@/lib/realtime';
import { formatCurrency } from '@/lib/format';
import { partnerOf, type ProjectEntry, type ProjectRow } from '@/lib/project-view';
import { RoundButton } from '@/components/detail-screen';
import { LinkRow, NowCard, StepRail } from '@/components/project-now';
import { ProjectRoad } from '@/components/project-road';
import { EntryContent, PaymentProof, useProjectJob } from '@/components/project-job';
import { ProjectMore } from '@/components/project-more';
import { ProjectReviews } from '@/components/project-reviews';
import { PortfolioPrompt } from '@/components/portfolio-prompt';
import { Button, EdgeFade, ErrorState, ScreenScroll, SkeletonCard, Txt, type SheetRef } from '@/components/ui';

const ROAD_TITLE = 56;

export default function ProjectScreen() {
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const me = useSession((s) => s.profile?.id);
  const scroller = useRef<ScrollView>(null);
  const menu = useRef<SheetRef>(null);
  const reviewsAt = useRef(0);
  const [roadStart, setRoadStart] = useState(0);
  const [view, setView] = useState(0);
  /**
   * "From start to finish" has reached the top and stopped: now the road scrolls,
   * not the page. A few points early, because a page can end a hair short of it.
   */
  const [onRoad, setOnRoad] = useState(false);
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

  const goRoad = (there: boolean) => scroller.current?.scrollTo({ y: there ? roadStart : 0, animated: true });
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
    ? () => router.push(brand ? { pathname: '/creator/[username]', params: { username, name: partner.name } } : { pathname: '/business/[username]', params: { username } })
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

  // The plan or the draft itself sits on the card that asks about it.
  const judging = isJudging(moment);
  const work = judging ? workOnShow(project, feed?.entries ?? []) : undefined;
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
          <Txt variant="bodyStrong" numberOfLines={1} style={{ fontWeight: '600' }}>{project.title}</Txt>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2, maxWidth: '100%' }}>
            <Txt variant="footnote" tone="muted" numberOfLines={1} style={{ flexShrink: 1 }}>with {partner.name}</Txt>
            {openProfile ? <Txt variant="footnote" style={{ fontWeight: '600', color: t.color.brand }}> · View profile</Txt> : null}
          </View>
        </Pressable>
        <RoundButton label="More options" onPress={() => menu.current?.expand()}><EllipsisVertical size={20} color={t.color.content} /></RoundButton>
      </View>

      <ScreenScroll scroller={scroller} refreshing={refreshing} onRefresh={() => { refresh(); reloadFeed(); reloadMoney(); }} contentContainerStyle={{ gap: t.spacing.lg, paddingBottom: 0 }}
        onLayout={(e) => setView(e.nativeEvent.layout.height)}
        onScroll={(e) => { const there = roadStart > 0 && e.nativeEvent.contentOffset.y >= roadStart - 12; if (there !== onRoad) setOnRoad(there); }}
        snapToOffsets={roadStart > 0 ? [roadStart] : undefined}
        snapToStart={false}
        showsVerticalScrollIndicator={false}
      >
        {path.step >= 0 && project.status !== 'cancelled' ? (
          <Pressable
            onPress={() => goRoad(true)}
            accessibilityRole="button"
            accessibilityHint="Shows where you are on the road"
          >
            <StepRail path={path} />
          </Pressable>
        ) : null}

        <NowCard moment={moment} label={label} busy={job.busy} error={job.error} onAct={job.act}>
          {asked ? <PaymentProof claim={asked} tone={t.color.white} /> : null}
          {work ? <EntryContent entry={work} onCard /> : null}
          {judging && !work && moment.primary?.act !== 'approve_final' ? (
            <Txt variant="footnote" style={{ color: t.color.white }}>Nothing was added here. It may be in your chat with {partner.short}.</Txt>
          ) : null}
        </NowCard>

        {facts.length > 0 ? (
          <View style={{ flexDirection: 'row', borderRadius: 24, backgroundColor: t.color.surface, paddingVertical: 14, paddingHorizontal: 6 }}>
            {facts.map((f, i) => (
              <View key={f.label} style={{ flex: 'wide' in f ? 1 : undefined, flexShrink: 1, paddingHorizontal: 10, gap: 1, borderLeftWidth: i ? 1 : 0, borderLeftColor: t.color.hairlineStrong }}>
                <Txt variant="footnote" tone="muted" style={{ fontWeight: '600' }}>{f.label}</Txt>
                <Txt variant="bodyStrong" numberOfLines={3} style={{ fontWeight: '600' }}>{f.value}</Txt>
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

        {/* As tall as the screen, so its title stops at the top and only the road moves under it. */}
        <View onLayout={(e) => setRoadStart(e.nativeEvent.layout.y)} style={{ height: view || undefined, marginHorizontal: -t.spacing.screen }}>
          <Pressable
            onPress={() => goRoad(!onRoad)}
            accessibilityRole="button"
            accessibilityLabel={onRoad ? 'From start to finish. Back to the top of the project' : 'From start to finish. Open'}
            style={({ pressed }) => ({ height: ROAD_TITLE, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, opacity: pressed ? 0.6 : 1 })}
          >
            <Txt variant="title3">From start to finish</Txt>
            {onRoad ? <ChevronUp size={19} color={t.color.contentMuted} /> : <ChevronDown size={19} color={t.color.contentMuted} />}
          </Pressable>
          {view > 0 ? (
            <View>
            <ProjectRoad
              path={path}
              tall={view - ROAD_TITLE}
              scrolls={onRoad}
              onLeave={() => goRoad(false)}
              bubble={closed ? undefined : moment.turn === 'them' && partner.short.length > 14 ? `Waiting for ${brand ? 'the creator' : 'the brand'}` : label}
              still={project.status === 'cancelled'}
              onOpen={(stages) => router.push({
                pathname: '/projects/[id]/stage/[stage]',
                params: { id, stage: stages.includes(project.current_stage) ? project.current_stage : stages[0] },
              })}
            >
              <LinkRow title="Files and receipts" onPress={() => router.push({ pathname: '/projects/[id]/files', params: { id } })} />
            </ProjectRoad>
            {/* The road melts into its title, wherever it has been scrolled to. */}
            <EdgeFade edge="top" soft height={56} color={t.color.surfaceCard} />
            </View>
          ) : null}
        </View>
      </ScreenScroll>
      <View><EdgeFade soft height={76} color={t.color.surfaceCard} /></View>

      {partner.id && !partner.deleted ? (
        <View style={{ paddingHorizontal: t.spacing.screen, paddingTop: 10, paddingBottom: insets.bottom + 10, backgroundColor: t.color.surfaceCard }}>
          <Button label={`Message ${partner.short.length > 22 ? 'the brand' : partner.short}`} icon={<MessageCircle size={19} color={t.color.surfaceCard} />} loading={opening} onPress={message} />
        </View>
      ) : null}

      {job.sheets}
      <ProjectMore menu={menu} project={project} me={me} partner={partner} paid={paidSoFar(project)} onProfile={openProfile} onChanged={reload} />
    </View>
  );
}
