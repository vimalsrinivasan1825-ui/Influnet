/**
 * Home — what needs you, then how it is going.
 *
 * ── SHAPE ─────────────────────────────────────────────────────────────
 *
 *   coloured top (logo row, then level, stars, getting verified, all badges) →
 *   creator (owner, 2026-12-30): search → link views, socials, projects, link taps
 *   → a proposal → requests → money → news → their page → projects → help →
 *   campaigns. Every card opens a section (components/home-cards.tsx).
 *   brand: money → four shortcuts → projects and views → awaiting → the rest
 *
 * On day one a creator has no money, so that card waits. Creators see live
 * campaigns, and topics to search them by, only when there is one.
 *
 * Rules worth keeping:
 *
 *  1. The top is a third of the screen (lib/home-hero.ts) and is kept for level,
 *     stars and badges (client, 2026-12-27).
 *  2. What someone else is waiting on is counted on the cards, and greets them
 *     when the app opens: a proposal, a project step, a request, a message.
 *  3. The full charts live one tap away, in app/insights.tsx. Cards here hold a
 *     figure and its shape, nothing more.
 *
 * "Whose move is it" comes from the API (`turn` / `next_action` per project) —
 * see projectTurn() in @influnet/core.
 */
import { useEffect, useMemo } from 'react';
import { Pressable, Share, View } from 'react-native';
import { Image } from 'expo-image';
import { useIsFocused, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { BadgeCheck, ChevronRight, Eye } from 'lucide-react-native';
import { BADGES, firstCollabCard, flowOf, followerRank, levelByNumber, LEVELS, nextStarTip, openNetworks, socialNetwork, VERIFIABLE } from '@influnet/core';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/lib/session';
import { useNotificationSummary } from '@/lib/notification-summary';
import { useInboxCount } from '@/lib/use-inbox-count';
import { useFetch } from '@/lib/use-fetch';
import { HOME_CACHE_KEY, loadHomeData } from '@/lib/home-data';
import { moneySummary, type HomeData, type Waiting } from '@/lib/home-model';
import { formatCount, formatCurrency } from '@/lib/format';
import { markLevelUpSeen, refreshLevelUp, useLevelUp } from '@/lib/level-up';
import { BADGE_ART, LEVEL_ART_LOCKED, STAR_ART } from '@/lib/level-up-art';
import { designsOpen } from '@/lib/page-designs/store';
import { publicProfileUrl, publicProfileUrlDisplay } from '@/lib/site';
import { ART } from '@/lib/topic-art';
import { CARD_ART, HOME_ART, SUBJECT } from '@/lib/home-art';
import { heroLook, useHeroScroll, useHeroSize } from '@/lib/home-hero';
import { setupOpen, useAppCards } from '@/lib/app-cards';
import { greets, offerToday, useToday } from '@/lib/today';
import type { Waitlist } from '@/lib/today-seen';
import { useVerificationNudge } from '@/lib/use-verification-nudge';
import { useFirstMilestone } from '@/lib/use-first-milestone';
import { collabNewsId, useFirstCollab } from '@/lib/first-collab';
import { collabArt, FirstCollabCard } from '@/components/first-collab/card';
import { BioLineCard } from '@/components/bio-line-card';
import { PublicEmailAsk } from '@/components/public-email';
import { useBioLineDue } from '@/lib/bio-line';
import { RankCard } from '@/components/rank-card';
import { AskBar } from '@/components/ask-bar';
import { INZU } from '@/components/inzu';
import { InzuHome } from '@/components/inzu-home';
import { isNewYear, touchInzu, useInzu, type InzuOption } from '@/lib/inzu';
import { HomeHero, HomeTopBar, type HeroSlide } from '@/components/home-hero';
import { HomeHeader } from '@/components/home-header';
import { NeedShortcuts, type Need, type Shortcut } from '@/components/home-needs';
import { MoneyCard, PageCard, ProposalCard, RequestsCard, SquareCards, WideCard, type Square } from '@/components/home-cards';
import { HomeTiles, TileBars, type Tile } from '@/components/home-tiles';
import { buildSetupSteps, setupSlide } from '@/components/home-setup-card';
import { HomeMilestoneCard } from '@/components/home-milestone-card';
import { HomeCampaignsPart } from '@/components/home-campaigns-part';
import { LaterPart } from '@/components/later-part';
import { useHomeReachScroll } from '@/lib/home-reach';
import { BrandStartCard } from '@/components/brand-start-card';
import { CreatorPicks } from '@/components/creator-picks';
import { BusinessCheckCard } from '@/components/business-check-card';
import { HomeSkeleton } from '@/components/home-skeleton';
import { HomeSection } from '@/components/home-section';
import { HomeInbox, type InboxItem } from '@/components/home-inbox';
import { HomeProjectsRail, type RailProject } from '@/components/home-projects-rail';
import { platformLabel } from '@/components/platform-mark';
import { SetupList } from '@/components/setup-list';
import { useRequestCounts } from '@/lib/use-request-counts';
import { VerifiedCelebration } from '@/components/verified-celebration';
import { useAppRatingPrompt } from '@/lib/app-rating';
import { VerificationStatusCard, type VerificationSummary } from '@/components/verification-status-card';
import { Appear, ErrorState, Screen, ScreenScroll, Txt, afterWindow } from '@/components/ui';


function greeting() {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

/** 0–1 through the project lifecycle. Unknown stages read as not started. */
function stageProgress(stage: string, flowKey?: string | null): { index: number; ratio: number; total: number } {
  const flow = flowOf({ flow_key: flowKey });
  const index = flow.stages.indexOf(stage);
  if (index < 0) return { index: 0, ratio: 0, total: flow.stages.length };
  return { index, ratio: (index + 1) / flow.stages.length, total: flow.stages.length };
}


export default function HomeScreen() {
  const t = useTheme();
  const router = useRouter();
  const focused = useIsFocused();
  const heroSize = useHeroSize();
  const heroScroll = useHeroScroll(heroSize);
  const profile = useSession((s) => s.profile);
  // Both "seen it" flags are per account, not per install — a shared device
  // must not swallow the second person's badge moment.
  const userId = useSession((s) => s.session?.user.id);
  // Drives the count on the header bell. Without this the bell was decorative —
  // HomeHeader accepts `unread`, and nothing ever gave it a number.
  const unreadNotifications = useInboxCount();
  // Null when the game is off, and for a brand.
  const levelUp = useLevelUp((s) => s.levelUp);
  const unreadLoaded = useNotificationSummary((s) => s.summary?.unread_messages_count);
  const unreadMessages = unreadLoaded ?? 0;

  // Usually already in the cache: the launch screen loads Home while the logo
  // is up (lib/home-data.ts), so this paints on mount instead of a skeleton.
  const { data, error, loading, refreshing, refresh } = useFetch<HomeData>(loadHomeData, {
    cacheKey: HOME_CACHE_KEY,
  });

  const home = data?.home;
  const reachScroll = useHomeReachScroll(!!home);
  const { state: collab } = useFirstCollab();

  const counts = home?.counts;
  const isCreator = (home?.role ?? profile?.role) === 'influencer';

  // ── Verification ────────────────────────────────────────────────
  // An older backend sends only the badge bit. Reconstructing the summary from
  // it keeps this screen working there, at the cost of falling back to the old
  // "you have a task" reading — which is what that backend can actually tell us.
  const verification: VerificationSummary | null = home
    ? (home.profile.verification ?? {
        status: (home.profile.verification_status ??
          'unverified') as VerificationSummary['status'],
        badge: home.profile.verified,
        ownership_verified: false,
        score: null,
        threshold: 0.85,
        checked_at: null,
        checklist: null,
      })
    : null;
  const { nudge, markCelebrated, dismiss } = useVerificationNudge(
    userId,
    isCreator ? verification : null,
  );

  // ── Whose move ──────────────────────────────────────────────────
  // Older builds of the API don't send `turn`; those projects fall into the
  // actionable list rather than vanishing from the screen entirely.
  const ongoing = home?.ongoing ?? [];
  const yourMove = ongoing.filter((p) => (p.turn ?? 'you') === 'you');

  const analytics = home?.analytics;
  const attention = home?.attention ?? null;
  const reach = home?.reach ?? null;
  const money = home?.money ?? null;
  const waiting = home?.waiting ?? null;
  const funnel = analytics?.funnel;
  const requestCounts = useRequestCounts(funnel, userId);

  /** Quiet projects, by id — a mark on the project's own card. */
  const stalledDays = new Map((analytics?.stalled ?? []).map((s) => [s.id, s.idle_days]));

  const bioLineDue = useBioLineDue(userId, isCreator && !!home?.public_profile?.bio_line_missing);
  const rank = isCreator ? followerRank(home?.public_profile?.follower_rank) : null;
  const hiddenSocials = isCreator
    ? (home?.public_profile?.unverified_socials ?? []).filter((k) => k !== 'instagram')
    : [];

  const proposals = counts?.awaiting_me ?? 0;
  const requests = counts?.pending_requests ?? 0;
  const dealsHref = { pathname: '/messages', params: { show: 'requests' } } as const;
  const openChat = (w: Waiting) =>
    router.push({ pathname: '/conversations/[id]', params: { id: w.id, name: w.partner ?? 'Chat' } });
  const who = (w: Waiting | undefined, fallback: string) =>
    w ? [w.budget != null ? formatCurrency(w.budget) : null, w.partner].filter(Boolean).join(' · ') || fallback : fallback;
  /** Straight to it when there is one, to the list when there are several. */
  const openProposals = () => {
    const one = proposals === 1 ? waiting?.proposals[0] : undefined;
    if (one) openChat(one);
    else router.push(dealsHref);
  };
  const openRequests = () => {
    const one = requests === 1 ? waiting?.requests[0] : undefined;
    if (one) router.push({ pathname: '/requests/[id]', params: { id: one.id } });
    else router.push('/requests');
  };
  const openTodo = () => router.push(yourMove.length === 1 ? `/projects/${yourMove[0].id}` : '/projects');
  const openMessages = () => router.push('/messages');

  const move = yourMove[0];
  const quiet = move ? stalledDays.get(move.id) : undefined;
  const firstProposal = waiting?.proposals[0];
  const firstRequest = waiting?.requests[0];

  /** Everything waiting, in the order it should be done, for
   *  the card that greets them (lib/today.ts). */
  const needs: Need[] = [];
  if (proposals) {
    needs.push({
      key: 'proposal',
      art: HOME_ART.proposal,
      title: proposals === 1 ? 'New proposal' : `${proposals} new proposals`,
      body: who(firstProposal, 'Accept the terms or send changes.'),
      button: proposals === 1 ? 'Review proposal' : 'Review proposals',
      onPress: openProposals,
    });
  }
  if (move) {
    needs.push({
      key: `project-${move.id}`,
      art: HOME_ART.todo,
      title: move.next_action,
      body: [move.partner, move.title, quiet ? `${quiet} days quiet` : null].filter(Boolean).join(' · '),
      button: 'Open project',
      onPress: () => router.push(`/projects/${move.id}`),
    });
  }
  if (requests) {
    needs.push({
      key: 'request',
      art: HOME_ART.requests,
      title: requests === 1 ? 'New request' : `${requests} new requests`,
      body: who(firstRequest, isCreator ? 'A brand wants to work with you.' : 'Waiting for your reply.'),
      button: requests === 1 ? 'See the request' : 'See requests',
      onPress: openRequests,
    });
  }
  if (unreadMessages) {
    needs.push({
      key: 'messages',
      art: HOME_ART.messages,
      title: `${unreadMessages} unread ${unreadMessages === 1 ? 'message' : 'messages'}`,
      body: 'Someone is waiting on a reply.',
      button: 'Open messages',
      onPress: openMessages,
    });
  }

  const collabCard = collab?.collab ? firstCollabCard(collab.collab, collab.terms) : null;
  if (collab?.collab && collabCard?.yours && needs.length < 4) {
    needs.push({
      key: 'first-collab',
      art: collabArt(collab.collab),
      title: collabCard.title,
      body: collabCard.body,
      button: collabCard.button,
      onPress: () => router.push('/first-collab'),
    });
  }

  // The card that greets them reads the same list. Keyed on what it says, not on
  // the array: that is new on every render, and this would never settle.
  const proposalIds = (waiting?.proposals ?? []).map((w) => `proposal:${w.id}:${w.budget ?? ''}`);
  const requestIds = (waiting?.requests ?? []).map((w) => `request:${w.id}`);
  const waitlist: Waitlist = {
    lead: [...proposalIds.slice(0, 1), ...requestIds.slice(0, 1), ...yourMove.map((p) => `project:${p.id}:${p.current_stage}`), ...(collab?.collab && collabCard?.yours ? [collabNewsId(collab.collab.status)] : [])],
    all: [...proposalIds, ...requestIds],
    messages: unreadLoaded ?? null,
  };
  // `waiting` is missing when the server could not read it: not the same as empty.
  const saying = home && waiting && nudge !== 'celebrate' ? JSON.stringify([waitlist, ...needs.map((n) => [n.key, n.title, n.body])]) : null;
  useEffect(() => {
    if (saying !== null) offerToday(needs, waitlist);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saying]);
  const greeted = useToday(greets);
  // Whatever he had to say in the middle has been said.
  const inzuOn = useInzu((s) => s.on);
  const met = useInzu((s) => !!s.seen?.includes('met') && (!isNewYear() || s.seen.includes('ny27')));
  const inzuReady = met && !greeted && nudge !== 'celebrate';

  const shortcuts: Shortcut[] = [
    { key: 'proposals', art: HOME_ART.proposal, label: 'Proposals', count: proposals, onPress: openProposals },
    { key: 'todo', art: HOME_ART.todo, label: 'To do', count: yourMove.length, onPress: openTodo },
    { key: 'requests', art: HOME_ART.requests, label: 'Requests', count: requests, onPress: openRequests },
    { key: 'messages', art: HOME_ART.messages, label: 'Messages', count: unreadMessages, onPress: openMessages },
  ];

  // Accounts brands cannot see until the creator proves them. Nobody is waiting
  // on these, so they come after the data.
  const verifyItems: InboxItem[] = [
    // Only when there is genuinely something to DO — i.e. the bio-link proof is
    // still missing. Someone who already did it during signup gets the progress
    // card below instead of being sent back to a finished task.
    isCreator && nudge === 'action'
      ? {
          key: 'verify',
          icon: <BadgeCheck size={20} color={t.color.content} />,
          title: 'Verify your Instagram',
          body: 'Brands cannot see it until you do.',
          onPress: () => router.push('/verification'),
        }
      : null,
    hiddenSocials.length > 0
      ? {
          key: 'verify-socials',
          icon: <BadgeCheck size={20} color={t.color.content} />,
          title:
            hiddenSocials.length === 1
              ? `Verify your ${socialNetwork(hiddenSocials[0])?.label ?? 'account'}`
              : `Verify ${hiddenSocials.length} accounts`,
          body: `Brands cannot see ${hiddenSocials.length === 1 ? 'it' : 'them'} until you do.`,
          onPress: () => router.push('/social-accounts'),
        }
      : null,
  ].filter((i) => i !== null);

  // ── Which of the two worlds is this? ────────────────────────────
  //
  // `first-run` is the strict reading of "this account has never done
  // anything": no project of any kind, no request ever received, nothing
  // waiting. It is deliberately strict — a single completed project is enough
  // history to earn the ordinary screen, and being shown a setup checklist
  // after you have already delivered work is insulting in a way an empty
  // dashboard is not.
  const hasAnyActivity =
    (counts?.ongoing ?? 0) > 0 ||
    (counts?.completed ?? 0) > 0 ||
    (funnel?.received ?? 0) > 0 ||
    proposals + requests + unreadMessages > 0;

  const firstRun = !!home && !hasAnyActivity;

  const pub = home?.public_profile ?? null;
  /** Campaigns wait for this; requests and projects do not. */
  const approved = (pub?.approval_status ?? 'approved') === 'approved';
  const setupSteps = buildSetupSteps({
    isCreator,
    // Business accounts have no bio; their equivalent "did you fill this in"
    // signal is the industry they picked at signup.
    hasBio: isCreator ? !!pub?.bio : !!pub?.industry,
    hasNiche: (pub?.niche?.length ?? 0) > 0,
    hasSocial: !!pub?.instagram_handle || !!pub?.youtube_handle,
    verified: verification?.badge ?? false,
    approved,
    hasActivity: hasAnyActivity,
  });
  const newSetup = useAppCards((s) => s.setup);
  // The short signup has its own list, so the older one stays away.
  const showSetup = firstRun && !setupOpen(newSetup) && setupSteps.some((s) => !s.done);

  /**
   * The 0 → first transition, announced once. See lib/use-first-milestone.ts.
   *
   * `profileViews` is passed through `attention` rather than `series`, because
   * the tile's own figure is the one the card is congratulating them on and the
   * two must not be able to disagree. Null attention (an unreadable view table)
   * stays null all the way down — it must never read as a first view.
   */
  const { milestone, acknowledge } = useFirstMilestone(userId, {
    profileViews: attention ? attention.profile_views : null,
    requestsReceived: funnel?.received ?? null,
    projects: (counts?.ongoing ?? 0) + (counts?.completed ?? 0),
    earned: money?.earned ?? null,
    paymentAmount: money?.last_payment?.amount ?? null,
    paymentFrom: money?.last_payment?.partner ?? null,
    isCreator,
  });

  // Your move first, then the ones with a partner.
  const railProjects: RailProject[] = [
    ...yourMove,
    ...ongoing.filter((p) => p.turn === 'them' || p.turn === 'none'),
  ]
    .slice(0, 8)
    .map((p) => {
      const { index, total } = stageProgress(p.current_stage, p.flow_key);
      return {
        id: p.id,
        title: p.title,
        partner: p.partner ?? 'Partner',
        nextAction: p.next_action,
        yourMove: (p.turn ?? 'you') === 'you',
        idleDays: stalledDays.get(p.id) ?? 0,
        stageIndex: index,
        stageTotal: total,
      };
    });

  // ── The four data cards ─────────────────────────────────────────
  const m = moneySummary(data);
  const hasTrend = m.months.some((x) => x.value > 0);
  const thisMonth = m.months[m.months.length - 1];
  const change = hasTrend ? (thisMonth?.value ?? 0) - (m.months[m.months.length - 2]?.value ?? 0) : 0;
  const verb = m.settled || !m.any ? (isCreator ? 'Earned' : 'Spent') : 'Agreed';
  const channels = [...(reach?.channels ?? [])].filter((c) => c.clicks > 0).sort((a, b) => b.clicks - a.clicks);
  const viewDelta = attention?.profile_views_delta_pct;
  const active = counts?.ongoing ?? 0;
  const insight = (show: 'money' | 'profile' | 'visitors') => () => router.push({ pathname: '/insights', params: { show } });

  const moneyTile: Tile = {
    key: 'money',
    art: HOME_ART.money,
    wide: true,
    label: hasTrend ? `${verb} in ${thisMonth?.label ?? 'this month'}` : m.inProgress > 0 ? 'In active projects' : verb,
    figure: formatCurrency(hasTrend ? (thisMonth?.value ?? 0) : m.inProgress),
    note:
      m.pending > 0
        ? `${formatCurrency(m.pending)} ${isCreator ? 'to come' : 'due to pay'}`
        : !hasTrend
          ? m.inProgress > 0 ? 'Agreed so far' : 'No payments yet'
          : change === 0
            ? 'Same as last month'
            : `${formatCurrency(Math.abs(change))} ${change > 0 ? 'more' : 'less'}`,
    chart: hasTrend ? <TileBars color={SUBJECT.money} values={m.months.map((x) => x.value)} /> : undefined,
    onPress: insight('money'),
  };
  const views = attention?.profile_views ?? 0;
  const viewsTile: Tile = {
    key: 'profile',
    art: HOME_ART.views,
    label: 'Your page',
    figure: attention ? formatCount(views) : 'Views',
    unit: attention ? (views === 1 ? 'view' : 'views') : undefined,
    note: !views ? 'Share it' : viewDelta != null && viewDelta !== 0 ? `${viewDelta > 0 ? 'Up' : 'Down'} ${Math.abs(viewDelta)}%` : `Last ${attention?.window_days ?? 30} days`,
    onPress: insight('profile'),
  };

  // An older server sends no list; the two names it does send stand in.
  const socials = pub?.connected_socials?.map((s) => s.platform)
    ?? [pub?.instagram_handle ? 'instagram' : null, pub?.youtube_handle ? 'youtube' : null].filter((k) => k !== null);
  const dataTiles: Tile[] = [
    {
      key: 'projects',
      art: HOME_ART.projects,
      label: 'Projects',
      figure: String(active),
      unit: 'active',
      note: yourMove.length > 0 ? `${yourMove.length} waiting for you` : active > 0 ? 'In progress' : `${counts?.completed ?? 0} finished`,
      onPress: () => router.push('/projects'),
    },
    viewsTile,
    {
      key: 'awaiting',
      art: HOME_ART.proposal,
      wide: true,
      label: 'Awaiting reply',
      figure: String(counts?.awaiting_them ?? 0),
      unit: 'sent',
      note: 'Proposals with creators',
      onPress: () => router.push(dealsHref),
    },
  ];

  /** A business that has no project yet, running or finished. */
  const firstProject = active + (counts?.completed ?? 0) === 0;

  const username = pub?.username ?? null;
  const badges = levelUp?.badges.length ?? 0;
  const shareProfile = () =>
    username ? void Share.share({ message: publicProfileUrl(username) }).catch(() => {}) : router.push('/edit-profile');

  /** A brand's day one: places to go. */
  const startTiles: Tile[] = [
    { key: 'find', label: 'Creators', figure: 'Find one', note: 'Send a request', art: ART.search, onPress: () => router.push('/search') },
    { key: 'post', label: 'Campaigns', figure: 'Post one', note: approved ? 'Creators apply' : 'Once verified', art: ART.megaphone, onPress: () => router.push('/campaigns/new') },
    { key: 'page', label: 'Your page', figure: 'Finish it', note: 'Creators check', art: ART.briefcase, onPress: () => router.push('/profile') },
    { key: 'guides', label: 'Guides', figure: 'Watch', note: 'Short videos', art: ART.video, onPress: () => router.push('/guides') },
  ];

  // ── A creator's cards ───────────────────────────────────────────
  // Projects says how many are waiting for them, then how many are with the brand
  // (owner, 2026-12-30): "active" alone gave them nothing to do.
  const theirs = Math.max(0, active - yourMove.length);
  const mainCards: Square[] = [
    { key: 'views', title: 'Link views', figure: attention ? formatCount(views) : '–', lines: [{ text: viewsTile.note?.replace(/^Last /, 'In ') ?? '' }], icon: Eye, art: CARD_ART.views, onPress: insight('profile') },
    {
      key: 'socials', title: 'Socials', ground: 'pink', art: CARD_ART.socials, socials,
      figure: String(socials.length), unit: `of ${openNetworks(socials).length}`,
      lines: [{ text: socials.length ? 'Added' : 'Add' }],
      onPress: () => router.push(socials.length ? '/social-analytics' : '/social-accounts'),
    },
    {
      key: 'projects', title: 'Projects', art: CARD_ART.projects, figure: String(active), unit: 'active',
      lines: active
        ? [
            // Short on purpose: the picture is half the card.
            ...(yourMove.length ? [{ text: `${yourMove.length} need${yourMove.length === 1 ? 's' : ''} you`, mine: true }] : []),
            ...(theirs ? [{ text: `${theirs} need${theirs === 1 ? 's' : ''} brand` }] : []),
          ]
        : [{ text: counts?.completed ? `${counts.completed} finished` : 'None yet' }],
      onPress: () => router.push('/projects'),
    },
    { key: 'taps', title: 'Link taps', address: profile?.username ? publicProfileUrlDisplay(profile.username) : undefined, figure: formatCount(reach?.clicks ?? 0), lines: [{ text: channels[0] ? platformLabel(channels[0].link_type) : 'None yet' }], art: CARD_ART.taps, onPress: insight('visitors') },
  ];
  const placeCards: Square[] = [
    { key: 'reminders', title: 'Reminders', lines: [{ text: 'Plan your shoots' }], ground: 'white', art: CARD_ART.calendar, onPress: () => router.push('/reminders') },
    { key: 'portfolio', title: 'Portfolio', lines: [{ text: 'Add past work' }], art: ART.camera, onPress: () => router.push('/portfolio') },
  ];
  const helpCards: Square[] = [
    verification?.badge
      ? { key: 'guides', title: 'How to', lines: [{ text: 'Short videos' }], ground: 'white', art: ART.rocket, onPress: () => router.push('/guides') }
      : { key: 'verify', title: 'Get verified', lines: [{ text: 'So brands find you' }], ground: 'white', art: CARD_ART.verified, onPress: () => router.push('/verification') },
    { key: 'campaigns', title: 'Campaigns', lines: [{ text: 'Apply to brands' }], art: CARD_ART.campaigns, onPress: () => router.push('/campaigns') },
  ];

  // ── The coloured top ────────────────────────────────────────────
  // Fixed slides: their level, Inzu, stars, getting verified, all badges. This list
  // is the one place to change for a season or a festival. Proposals, requests and
  // messages are not here on purpose: they are on the shortcuts below.
  const level = isCreator ? levelByNumber(levelUp?.level) : null;
  const go = (href: string) => () => router.push(href as never);
  const slides: HeroSlide[] = [];
  if (levelUp) {
    // From the phone's own copy, so it is here before the rest has loaded.
    slides.push(
      level
        ? { key: 'level', title: level.name, body: '', level: levelUp }
        : { key: 'find-level', art: LEVEL_ART_LOCKED.debut, title: 'Verify to get your badge', body: 'Your followers decide which one', button: 'Verify', onPress: go('/verification') },
    );
    slides.push({ key: 'stars', art: STAR_ART, title: 'Earn more stars', body: nextStarTip(levelUp), button: 'See how', onPress: go('/level?show=earn') });
  }
  if (home) {
    const setup = showSetup ? setupSlide(setupSteps, isCreator, (href) => router.push(href as never)) : null;
    const verify = isCreator ? verifySlide() : null;
    // A brand's check has its own card under this, which knows how far it is.
    if (setup && !['verify', 'first', 'approved'].includes(setup.step)) slides.push(setup.slide);
    else if (verify) slides.push(verify);
    if (!isCreator) {
      // Until they are verified a campaign is refused, so only the request is offered.
      if (approved) slides.push({ key: 'post', art: ART.megaphone, title: 'Post a campaign', body: 'Creators apply to you', button: 'Post one', onPress: go('/campaigns/new') });
      slides.push({ key: 'find', art: ART.search, title: 'Find a creator', body: approved ? 'Look them up and send a request' : 'Send a request today, no need to wait', button: 'Search', onPress: go('/search') });
    } else if (!levelUp && slides.length === 0) {
      slides.push({ key: 'share', art: HOME_ART.views, title: 'Share your profile', body: 'See who opens your link', button: 'Share', onPress: shareProfile });
    }
  }
  if (levelUp) {
    slides.push({ key: 'badges', stack: level?.level ?? 1, title: 'All badges', body: level ? `You are at level ${level.level} of ${LEVELS.length}` : `${LEVELS.length} levels to reach`, button: 'See all', onPress: go('/level?show=badges') });
  }

  // Inzu's own card, second: he is new. He leads for the first three days of 2027.
  const firstName = (home?.profile.name ?? profile?.name ?? '').trim().split(/\s+/)[0] || null;
  const help: InzuOption[] = isCreator
    ? [
        verification && !verification.badge ? { label: 'Get verified', onPress: go('/verification') } : { label: 'Share my link', onPress: () => void shareProfile() },
        { label: 'Ask something', onPress: go('/ask') },
      ]
    : [
        { label: 'Find a creator', onPress: go('/search') },
        approved ? { label: 'Post a campaign', onPress: go('/campaigns/new') } : { label: 'Get verified', onPress: go('/business-verification') },
      ];
  if (home && inzuOn) {
    const party = isNewYear();
    slides.splice(party ? 0 : Math.min(1, slides.length), 0, {
      key: 'inzu',
      art: INZU[party ? 'cheer' : 'hello'],
      stands: true,
      title: party ? 'Happy 2027!' : 'Meet Inzu',
      body: party ? "I'm Inzu, your new helper" : "Stuck? I'll show you the way",
      button: 'Say hi',
      onPress: () => useInzu.setState({ card: { mood: 'hello', say: firstName ? `Hey ${firstName}!` : 'Hey!', more: 'What do you need?', options: help, later: 'Just saying hi' } }),
    });
  }

  /** The next account to prove. Null once there is none left. */
  function verifySlide(): HeroSlide | null {
    const slide = (title: string, body: string, button: string, href: string): HeroSlide => ({ key: 'verify', art: BADGE_ART.verified, title, body, button, onPress: go(href) });
    if (nudge === 'progress') return slide('Almost verified', 'We are checking your Instagram', 'See status', '/verification');
    if (!verification?.badge) return slide('Get verified', levelUp ? 'Prove your Instagram for +10' : 'Prove your Instagram is yours', 'Verify', '/verification');
    if (hiddenSocials.length > 0) {
      return slide(`Verify ${hiddenSocials.length === 1 ? (socialNetwork(hiddenSocials[0])?.label ?? 'an account') : `${hiddenSocials.length} accounts`}`, `Brands cannot see ${hiddenSocials.length === 1 ? 'it' : 'them'} until you do`, 'Verify', '/social-accounts');
    }
    const left = levelUp ? VERIFIABLE.filter((n) => !levelUp.stars.verified.includes(n)).length : 0;
    return left ? slide('Verify one more', '+10 stars for each account', 'Add account', '/social-accounts') : null;
  }
  const look = heroLook(isCreator, level?.key);

  useAppRatingPrompt(nudge === 'celebrate' || greeted);

  // Entrance ordering. One running counter rather than hard-coded indices, so
  // a section that does not render does not leave a hole in the stagger — the
  // cards that DO appear arrive back-to-back regardless of which ones those are.
  let step = 0;
  const nextStep = () => step++;

  return (
    <Screen padded={false} style={{ backgroundColor: t.color.surfaceCard }}>
      {/* Tabs stay mounted, so a light status bar left on here would follow the
          user to every white screen. */}
      {focused ? <StatusBar style="light" /> : null}

      {/* The badge is granted by a background pipeline, usually while the app
          is shut. Home is the first place its owner comes back to, so it is
          where the news gets delivered — once. */}
      <VerifiedCelebration
        visible={nudge === 'celebrate'}
        name={(home?.profile.name ?? profile?.name ?? '').trim().split(/\s+/)[0] || null}
        onDashboard={() => {
          markCelebrated();
          // Said here once already; the Verified badge must not say it again.
          markLevelUpSeen({ badges: ['verified'] });
        }}
        onSeeProfile={() => {
          markCelebrated();
          markLevelUpSeen({ badges: ['verified'] });
          afterWindow(() => router.push('/profile'));
        }}
      />

      <View style={{ flex: 1 }} onTouchStart={touchInzu}>
      <ScreenScroll
        refreshing={refreshing}
        onRefresh={() => {
          void refreshLevelUp();
          return refresh();
        }}
        onScroll={(e) => {
          heroScroll.onScroll(e);
          reachScroll.onScroll(e);
        }}
        onContentSizeChange={reachScroll.onContentSizeChange}
        onLayout={reachScroll.onLayout}
        offset={heroScroll.y}
        spinner={{ color: t.color.white, offset: heroSize.fold }}
        scrollIndicatorInsets={{ top: heroSize.fold }}
        header={<HomeHero slides={slides} look={look} size={heroSize} scroll={heroScroll} focused={focused} loading={loading} />}
      >
        {/* Unapproved businesses land here first, so this is where web's shell
            banner belongs. Renders nothing for everyone else. */}
        {!loading && !error && home && !isCreator && firstProject && pub?.approval_status !== 'rejected' ? <BrandStartCard waiting={!approved} focused={focused} /> : null}
        {/* A new business has no four boxes yet, so this is the next thing it sees. */}
        {!loading && !error && home && !isCreator && firstRun && pub?.approval_status !== 'rejected' ? <CreatorPicks /> : null}
        <BusinessCheckCard flush />
        {loading ? (
          <HomeSkeleton creator={isCreator} />
        ) : error ? (
          <ErrorState message={error} onRetry={refresh} />
        ) : (
          <>
            {/* Finds a section or answers a question. Never people. */}
            {isCreator ? (
              <Appear index={nextStep()}>
                <AskBar onPress={() => router.push('/ask')} />
              </Appear>
            ) : null}

            {/* The one section above the cards: a locked creator can do nothing else. */}
            {isCreator && newSetup && setupOpen(newSetup) ? (
              <Appear index={nextStep()}>
                <SetupList setup={newSetup} />
              </Appear>
            ) : null}

            {isCreator ? (
              <>
                <Appear index={nextStep()}>
                  <SquareCards cards={mainCards} />
                </Appear>
                {proposals > 0 ? (
                  <Appear index={nextStep()}>
                    <ProposalCard count={proposals} note={who(firstProposal, 'Accept the terms or send changes')} onPress={openProposals} />
                  </Appear>
                ) : null}
                {requestCounts ? (
                  <Appear index={nextStep()}>
                    <RequestsCard counts={requestCounts} onPress={() => router.push('/requests')} />
                  </Appear>
                ) : null}
                {firstRun ? null : (
                  <Appear index={nextStep()}>
                    <MoneyCard label={moneyTile.label} figure={moneyTile.figure} note={moneyTile.note} chart={moneyTile.chart} onPress={moneyTile.onPress} />
                  </Appear>
                )}
              </>
            ) : null}

            {/* A brand: what is waiting, then who to work with, then its money (owner, 2027-01-02). */}
            {firstRun || isCreator ? null : (
              <>
                <Appear index={nextStep()}>
                  <NeedShortcuts items={shortcuts} />
                </Appear>
                {pub?.approval_status !== 'rejected' ? <CreatorPicks /> : null}
                <Appear index={nextStep()}>
                  <HomeTiles tiles={[moneyTile]} />
                </Appear>
                <Appear index={nextStep()}>
                  <WideCard title="How Influnet works" note="From your request to the finished work" art={ART.rocket} onPress={() => router.push('/how-it-works')} />
                </Appear>
              </>
            )}

            {/* News, at most four times in an account's life. */}
            {milestone ? (
              <Appear index={nextStep()}>
                <HomeMilestoneCard milestone={milestone} onAcknowledge={acknowledge} />
              </Appear>
            ) : null}

            {/* ── How it is going ───────────────────────────────────── */}
            {isCreator ? null : (
              <Appear index={nextStep()}>
                <HomeTiles tiles={firstRun ? startTiles : dataTiles} />
              </Appear>
            )}

            {/* Nobody has worked with them here yet: say how a deal gets here (owner, 2026-12-31). */}
            {firstRun ? (
              <Appear index={nextStep()}>
                <WideCard title={isCreator ? 'Bring your brand deals here' : 'How Influnet works'} note={isCreator ? 'See how it works' : 'From your request to the finished work'} art={ART.rocket} onPress={() => router.push('/how-it-works')} />
              </Appear>
            ) : null}

            <LaterPart part={2}>{() => (<>
            {collab && (collab.collab || collab.locked) ? (
              <Appear index={nextStep()}>
                <FirstCollabCard state={collab} locked />
              </Appear>
            ) : null}

            {verifyItems.length > 0 && !showSetup && !newSetup?.locked ? (
              <Appear index={nextStep()}>
                <View style={[{ paddingHorizontal: 16, borderRadius: t.radii.xl, backgroundColor: t.color.surfaceCard }, t.shadows.card]}>
                  <HomeInbox items={verifyItems} />
                </View>
              </Appear>
            ) : null}

            {bioLineDue && userId && username ? (
              <Appear index={nextStep()}>
                <BioLineCard userId={userId} link={publicProfileUrl(username)} />
              </Appear>
            ) : null}

            {/* One question at a time: the bio line goes first. */}
            {isCreator && userId && username && !firstRun && !bioLineDue ? <PublicEmailAsk userId={userId} /> : null}

            {rank ? (
              <Appear index={nextStep()}>
                <RankCard rank={rank} username={username} />
              </Appear>
            ) : null}

            {/* Status, not a task: nothing here is waiting on the creator. */}
            {nudge === 'progress' && verification ? (
              <Appear index={nextStep()}>
                <HomeSection title="Verification" />
                <VerificationStatusCard
                  summary={verification}
                  onPress={() => router.push('/verification')}
                  onDismiss={dismiss}
                />
              </Appear>
            ) : null}

            {/* ── Their page, and tools that are otherwise only in the side menu ── */}
            {isCreator ? (
              <Appear index={nextStep()}>
                <HomeSection title="Your page" />
                <View style={{ gap: 12 }}>
                  <PageCard onShare={shareProfile} onEdit={() => router.push('/edit-profile')} onDesign={() => router.push(designsOpen() ? '/page-designs' : '/profile-design')} />
                  <WideCard title="Your links" note="Shop, blog, podcast, course" art={CARD_ART.taps} onPress={() => router.push('/links')} />
                  <SquareCards cards={placeCards} />
                </View>
              </Appear>
            ) : null}

            </>)}</LaterPart>

            <LaterPart part={3}>{() => (<>
            {/* ── Projects ──────────────────────────────────────────── */}
            {railProjects.length > 0 ? (
              <Appear index={nextStep()}>
                <HomeSection
                  title="Your projects"
                  action="All projects"
                  onAction={() => router.push('/projects')}
                />
                <HomeProjectsRail
                  projects={railProjects}
                  onOpen={(id) => router.push(`/projects/${id}`)}
                />
              </Appear>
            ) : null}

            {isCreator ? (
              <Appear index={nextStep()}>
                <HomeSection title="Made for creators" />
                <View style={{ gap: 12 }}>
                  {firstRun ? null : <WideCard title="How Influnet works" note="From link to payment" art={ART.rocket} onPress={() => router.push('/how-it-works')} />}
                  <WideCard title="How you get paid" note="See each step" art={CARD_ART.paidSafely} onPress={() => router.push({ pathname: '/ask', params: { q: 'paid' } })} />
                  <SquareCards cards={helpCards} />
                  <WideCard title="Need help?" note="Chat with our team" art={CARD_ART.support} onPress={() => router.push('/support')} />
                </View>
              </Appear>
            ) : null}

            </>)}</LaterPart>

            <LaterPart part={4}>{() => <HomeCampaignsPart isCreator={isCreator} showSetup={showSetup} pulled={refreshing} />}</LaterPart>
          </>
        )}
      </ScreenScroll>
      </View>

      <InzuHome ready={!!home && inzuReady} focused={focused} greeting={greeting()} name={firstName} help={help} />

      {/* After the page, so it is drawn over it. */}
      <HomeTopBar look={look} size={heroSize} scroll={heroScroll}>
        <HomeHeader
          name={home?.profile.name ?? profile?.name ?? null}
          greeting={greeting()}
          isCreator={isCreator}
          star={isCreator && !!levelUp}
          unread={unreadNotifications}
        />
      </HomeTopBar>
    </Screen>
  );
}
