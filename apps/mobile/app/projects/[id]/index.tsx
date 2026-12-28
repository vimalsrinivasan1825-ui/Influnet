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
import { liveClaim, paidSoFar, projectMoment, projectPath, projectSide, type OutsidePaymentClaim } from '@influnet/core';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/lib/session';
import { endpoints } from '@/lib/api';
import { useFetch } from '@/lib/use-fetch';
import { useProjectLive } from '@/lib/realtime';
import { partnerOf, type ProjectEntry, type ProjectRow } from '@/lib/project-view';
import { RoundButton } from '@/components/detail-screen';
import { lookAt } from '@/lib/look-at';
import { Bounce } from '@/components/bounce';
import { WorkPeek } from '@/components/work-media';
import { DealFacts, FilesButton, NowCard, StepRail, nextOf } from '@/components/project-now';
import { ProjectRoad } from '@/components/project-road';
import { PaymentProof, useProjectJob } from '@/components/project-job';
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
  /** Where the page's first part starts, and whether the road's title is still under the fold. */
  const [topAt, setTopAt] = useState(0);
  const [under, setUnder] = useState(false);
  const offset = useRef(0);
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

  const saved = data?.project;
  const partner = saved ? partnerOf(saved, me) : null;
  const username = data?.other_party?.username;
  const brand = saved ? projectSide(saved, me) === 'business' : false;
  const claim = saved ? liveClaim(money?.claims, saved.current_stage) : null;

  const job = useProjectJob({
    project: saved, me, claim, partner: partner?.short ?? 'them', onChanged: reload,
    onRate: () => scroller.current?.scrollTo({ y: reviewsAt.current, animated: true }),
  });
  const project = job.shown;

  useEffect(() => { setUnder(roadStart > 0 && view > 0 && offset.current + view < roadStart + ROAD_TITLE - 6); }, [roadStart, view]);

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

  // To approve something you first see it: the card shows it small and opens it.
  const look = lookAt(project, moment, feed?.entries ?? []);
  const openStep = () => router.push({ pathname: '/projects/[id]/stage/[stage]', params: { id, stage: project.current_stage } });
  const asked = moment.primary?.act === 'confirm_payment' && claim ? claim : null;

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
            {openProfile ? <Txt variant="footnote" numberOfLines={1} style={{ flexShrink: 0, fontWeight: '600', color: t.color.brand }}> · View profile</Txt> : null}
          </View>
        </Pressable>
        <RoundButton label="More options" onPress={() => menu.current?.expand()}><EllipsisVertical size={20} color={t.color.content} /></RoundButton>
      </View>

      <ScreenScroll scroller={scroller} refreshing={refreshing} onRefresh={() => { refresh(); reloadFeed(); reloadMoney(); }} contentContainerStyle={{ gap: t.spacing.lg, paddingBottom: 0 }}
        onLayout={(e) => setView(e.nativeEvent.layout.height)}
        onScroll={(e) => {
          const y = e.nativeEvent.contentOffset.y;
          offset.current = y;
          const there = roadStart > 0 && y >= roadStart - 12;
          if (there !== onRoad) setOnRoad(there);
          const hidden = roadStart > 0 && y + view < roadStart + ROAD_TITLE - 6;
          if (hidden !== under) setUnder(hidden);
        }}
        snapToOffsets={roadStart > 0 ? [roadStart] : undefined}
        snapToStart={false}
        showsVerticalScrollIndicator={false}
      >
        {/* At least a screen tall, less the road's title, so that title is what shows at the very bottom. */}
        <View
          onLayout={(e) => setTopAt(e.nativeEvent.layout.y)}
          style={{ gap: t.spacing.lg, minHeight: view > 0 ? Math.max(0, view - ROAD_TITLE - t.spacing.lg - topAt) : undefined }}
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

        <NowCard moment={moment} label={label} next={job.waiting ? null : nextOf(project, moment, partner.short)} busy={job.busy} error={job.error} onAct={job.waiting ? undefined : job.act}
          look={look ? { label: look.label, main: look.main, onPress: openStep } : undefined}
        >
          {asked ? <PaymentProof claim={asked} tone={t.color.white} /> : null}
          {look?.main && look.work ? <WorkPeek entry={look.work} label={look.label} onPress={openStep} /> : null}
        </NowCard>

        <DealFacts project={project} brand={brand} />
        <FilesButton onPress={() => router.push({ pathname: '/projects/[id]/files', params: { id } })} />
        {project.description?.trim() ? <Txt variant="callout" tone="soft">{project.description.trim()}</Txt> : null}

        {finished && !brand ? <PortfolioPrompt projectId={id} title={project.title} brand={partner.name} /> : null}
        {finished ? (
          <View onLayout={(e) => { reviewsAt.current = topAt + e.nativeEvent.layout.y; }} style={{ gap: t.spacing.md }}>
            <ProjectReviews projectId={id} partner={partner.short} />
          </View>
        ) : null}
        </View>

        {/* As tall as the screen, so its title stops at the top and only the road moves under it. */}
        <View onLayout={(e) => setRoadStart(e.nativeEvent.layout.y)} style={{ height: view || undefined, marginHorizontal: -t.spacing.screen }}>
          <Pressable
            onPress={() => goRoad(!onRoad)}
            accessibilityRole="button"
            accessibilityLabel={onRoad ? 'From start to finish. Back to the top of the project' : 'From start to finish. Open'}
            style={({ pressed }) => ({ height: ROAD_TITLE, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, opacity: pressed ? 0.6 : 1 })}
          >
            <Txt variant="title3">From start to finish</Txt>
            {onRoad ? <ChevronUp size={19} color={t.color.contentMuted} /> : <Bounce><ChevronDown size={22} strokeWidth={2.6} color={t.color.brand} /></Bounce>}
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
            />
            {/* The road melts into its title, wherever it has been scrolled to. */}
            <EdgeFade edge="top" soft height={56} color={t.color.surfaceCard} />
            </View>
          ) : null}
        </View>
      </ScreenScroll>
      {onRoad ? <View><EdgeFade soft height={76} color={t.color.surfaceCard} /></View> : null}
      {/* The same title, held at the bottom while the real one is still further down. */}
      {under ? (
        <View>
          <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0 }}>
            <View style={{ height: 0 }}><EdgeFade soft height={36} color={t.color.surfaceCard} /></View>
            <Pressable
              onPress={() => goRoad(true)}
              accessibilityRole="button"
              accessibilityLabel="From start to finish. Open"
              style={{ height: ROAD_TITLE, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: t.color.surfaceCard }}
            >
              <Txt variant="title3">From start to finish</Txt>
              <Bounce><ChevronDown size={22} strokeWidth={2.6} color={t.color.brand} /></Bounce>
            </Pressable>
          </View>
        </View>
      ) : null}

      {partner.id && !partner.deleted ? (
        <View style={{ paddingHorizontal: t.spacing.screen, paddingTop: 10, paddingBottom: insets.bottom + 10, backgroundColor: t.color.surfaceCard }}>
          {/* On your turn the job is the one strong button; the chat steps back. */}
          <Button
            label={`Message ${partner.short.length > 22 ? (brand ? 'the creator' : 'the brand') : partner.short}`}
            variant={moment.turn === 'you' ? 'secondary' : 'primary'}
            size={moment.turn === 'you' ? 'md' : 'lg'}
            icon={<MessageCircle size={19} color={moment.turn === 'you' ? t.color.content : t.color.surfaceCard} />}
            loading={opening}
            onPress={message}
          />
        </View>
      ) : null}

      {job.sheets}
      <ProjectMore menu={menu} project={project} me={me} partner={partner} paid={paidSoFar(project)} onProfile={openProfile} onChanged={reload} />
    </View>
  );
}
