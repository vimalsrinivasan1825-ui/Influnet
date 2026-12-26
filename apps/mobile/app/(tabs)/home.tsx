/**
 * Home — the action console.
 *
 * It answers one question, "what do I do next?", then two smaller ones: how is
 * the money, and is anyone looking at me. The showcase (posts, videos, ratings)
 * lives on Profile.
 *
 * ── SHAPE (mobile v3, 2026-12-23) ─────────────────────────────────────
 *
 *   today's star → next move → everything else waiting → money → projects → profile → campaigns
 *
 * Rules worth keeping:
 *
 *  1. ONE accent button on the screen, on the next move. If a project is waiting
 *     on you it leads; otherwise the most urgent request, proposal or message
 *     takes the same slot.
 *  2. Three things are cards: the next move, the money, and a project you can
 *     open. Everything else is type and rules on a white page. The version
 *     before this put all eleven sections in identical white boxes, so nothing
 *     looked more important than anything else.
 *  3. NOTHING IS SAID TWICE. The project in the lead card is not in the rail.
 *     Money has one card. "Your move" and "quiet for 9 days" are marks on a
 *     project, never a second list of the same projects.
 *  4. A section with nothing in it is not drawn. A new account gets the setup
 *     card and campaigns, not a row of zeros.
 *
 * "Whose move is it" comes from the API (`turn` / `next_action` per project) —
 * see projectTurn() in @influnet/core.
 */
import { NextUpHero, YourMoveHero } from '@/components/your-move-hero';
import { HomeMoneyCard } from '@/components/home-money-card';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import {
  BadgeCheck,
  ChevronRight,
  Handshake,
  Inbox,
  MessageCircle,
} from 'lucide-react-native';
import { flowOf, followerRank, isMutualSignoffStage, socialNetwork } from '@influnet/core';
import { RankCard } from '@/components/rank-card';
import { LevelCard } from '@/components/level-up/level-card';
import { StreakCard } from '@/components/level-up/streak-card';
import { markLevelUpSeen, refreshLevelUp, useLevelUp } from '@/lib/level-up';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/lib/session';
import { endpoints } from '@/lib/api';
import { useNotificationSummary } from '@/lib/notification-summary';
import { useInboxCount } from '@/lib/use-inbox-count';
import { useFetch } from '@/lib/use-fetch';
import { HOME_CACHE_KEY, loadHomeData } from '@/lib/home-data';
import {
  humanizeStage,
} from '@/lib/format';
import { useVerificationNudge } from '@/lib/use-verification-nudge';
import { useFirstMilestone } from '@/lib/use-first-milestone';
import { FirstRunHeadline, HomeHeader } from '@/components/home-header';
import {
  HomeBrowseCampaigns,
  HomeSetupCard,
  buildSetupSteps,
} from '@/components/home-setup-card';
import { HomeMilestoneCard } from '@/components/home-milestone-card';
import { HomeCampaignsRail, type RailCampaign } from '@/components/home-campaigns-rail';
import { ApprovalBanner } from '@/components/approval-banner';
import { HomeSkeleton } from '@/components/home-skeleton';
import { HomeVisitors } from '@/components/home-visitors';
import { TopicRail } from '@/components/topic-rail';
import { HomeSection } from '@/components/home-section';
import { HomeInbox, type InboxItem } from '@/components/home-inbox';
import { HomeInsights, type InsightFact } from '@/components/home-insights';
import { HomeProjectsRail, type RailProject } from '@/components/home-projects-rail';
import { VerifiedCelebration } from '@/components/verified-celebration';
import { AppRatingPrompt } from '@/components/app-rating-prompt';
import {
  VerificationStatusCard,
  type VerificationSummary,
} from '@/components/verification-status-card';
import {
  Appear,
  ErrorState,
  Screen,
  ScreenScroll,
  Txt,
  type TrendPoint,
} from '@/components/ui';

const TROPHY = require('../../assets/home/caught-up.png');
const MEGAPHONE = require('../../assets/home/campaigns.png');

/** One active project, with the API's verdict on whose move it is. */
interface OngoingProject {
  id: string;
  title: string;
  status: string;
  current_stage: string;
  flow_key?: string | null;
  budget: number | null;
  updated_at: string;
  partner: string | null;
  my_side: 'business' | 'creator';
  /** 'you' — actionable now. 'them' — waiting. 'none' — finished. */
  turn: 'you' | 'them' | 'none';
  /** Short imperative for whoever the turn belongs to. */
  next_action: string;
  /** Days since anything happened on this project. */
  idle_days: number;
  /**
   * The current stage's sign-off state; null on a stage that leaves by another
   * exit. Absent on an older backend, which falls back to the stage kind.
   */
  signoff?: { mine_at: string | null; theirs_at: string | null } | null;
}

/**
 * The figures that answer "how is it actually going?" — computed server-side
 * in /api/home from rows it already had, so this costs no extra round trip.
 */
interface HomeAnalytics {
  month: {
    current: number;
    previous: number;
    /** Null when last month was zero — a percentage off nothing is not insight. */
    delta_pct: number | null;
    label: string;
  };
  avg_deal_size: number | null;
  /** Active work grouped into Setup / Production / Review / Payment. */
  phases: { label: string; value: number }[];
  /** Active projects nobody has touched in a week or more, worst first. */
  stalled: { id: string; title: string; partner: string | null; idle_days: number; turn: string }[];
  funnel: {
    received: number;
    accepted: number;
    completed: number;
    accept_rate: number | null;
    completion_rate: number | null;
  };
}

/** Who has been looking. Null when the backend cannot read it — see /api/home. */
interface HomeAttention {
  profile_views: number;
  profile_views_prior: number;
  profile_views_delta_pct: number | null;
  /** Distinct brands, all time. Null for a business account. */
  business_viewers: number | null;
  window_days: number;
}

/**
 * Thirty days of daily counts per tile, oldest first — the sparkline data.
 *
 * Absent entirely on an older backend, which is why every read below goes
 * through `series?.x` and StatCard treats undefined as "draw no chart" rather
 * than "draw a flat line". A flat line is a claim about the data; no line is
 * the truth, which is that this deploy cannot tell us.
 */
interface HomeSeries {
  window_days: number;
  /** Null — not zero-filled — when the view table could not be read. */
  profile_views: number[] | null;
  requests: number[];
  projects_started: number[];
  completed: number[];
}

/** Clicks OUT of the public profile, by destination. */
interface HomeReach {
  people: number;
  clicks: number;
  delta_pct: number | null;
  channels: { link_type: string; clicks: number; people: number }[];
  window_days: number;
}

/** Settled and outstanding money, in rupees. */
interface HomeMoney {
  earned: number;
  /**
   * The most recent settled payment, named — the first-payment milestone card
   * reads this for its body. Absent on an older backend. See /api/home.
   */
  last_payment?: { amount: number; partner: string | null } | null;
  pending: number;
  windows: { week: number; month: number; year: number };
  /**
   * False when nothing has ever settled through the platform. The trend chart
   * falls back to agreed budgets in that case, and this is what lets the card
   * say so instead of calling budgets "earnings".
   */
  settled_payments_exist: boolean;
}

/**
 * Only what Home reads. The endpoint still returns the social snapshot, the
 * audience split and the reviews — Profile is what renders those now, and
 * listing them here again invites them back onto this screen.
 */
interface HomePayload {
  role: string;
  profile: {
    name: string;
    location: string | null;
    verified: boolean;
    verification_status: string;
    /**
     * The full verification picture, added so Home can tell "you have a task"
     * apart from "we're still scoring you". Absent on an older backend — every
     * reader below tolerates undefined and falls back to the `verified` bit.
     */
    verification?: VerificationSummary;
  };
  /**
   * The public-facing record, read here for exactly one purpose: deciding which
   * setup steps are already done (see buildSetupSteps). Both roles' shapes are
   * optional on every field because this is the one place Home reads a profile
   * it does not own the schema of.
   */
  public_profile?: {
    username?: string | null;
    bio?: string | null;
    niche?: string[] | null;
    instagram_handle?: string | null;
    youtube_handle?: string | null;
    industry?: string | null;
    website?: string | null;
    approval_status?: string | null;
    /** 1, 5 or 10: top percent by Instagram followers. */
    follower_rank?: number | null;
    /** Accounts brands cannot see until they are proven. */
    unverified_socials?: string[] | null;
  } | null;
  ongoing: OngoingProject[];
  /** All absent on an older backend; every reader below tolerates that. */
  analytics?: HomeAnalytics;
  attention?: HomeAttention | null;
  series?: HomeSeries | null;
  reach?: HomeReach | null;
  money?: HomeMoney | null;
  counts: {
    ongoing: number;
    completed: number;
    your_turn: number;
    awaiting_me: number;
    awaiting_them: number;
    pending_requests: number;
  };
}

/** The two role dashboards differ only in what they name the same two series. */
interface DashboardPayload {
  stats?: { pipeline_value?: number; completed_value?: number };
  earnings_trend?: { week: string; amount: number }[];
  /** The business route's key is `spend`; `amount` is kept for older payloads. */
  weekly_spend?: { week: string; spend?: number; amount?: number }[];
  /**
   * Per-counterparty buckets, `{ period, s0, s1, …, other }` — calendar months
   * because Home asks with ?range=month. Summed across keys for the money card.
   */
  earnings_by_brand?: Record<string, number | string>[];
  request_breakdown?: { name: string; value: number }[];
  pipeline_data?: { name: string; value: number }[];
}

interface HomeData {
  home: HomePayload;
  dashboard: DashboardPayload | null;
  /**
   * Live campaigns for the rail. Empty array and null mean different things and
   * are both handled: empty means the board really has nothing (the section is
   * removed), null means the request failed and the section is removed too —
   * but only the section, never the screen.
   */
  campaigns: RailCampaign[] | null;
}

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
  const profile = useSession((s) => s.profile);
  // Both "seen it" flags are per account, not per install — a shared device
  // must not swallow the second person's badge moment.
  const userId = useSession((s) => s.session?.user.id);
  // Drives the count on the header bell. Without this the bell was decorative —
  // HomeHeader accepts `unread`, and nothing ever gave it a number.
  const unreadNotifications = useInboxCount();
  // Null when the game is off, so the streak card takes no space then.
  const playing = useLevelUp((s) => !!s.levelUp);
  const unreadMessages = useNotificationSummary((s) => s.summary?.unread_messages_count ?? 0);


  // Usually already in the cache: the launch screen loads Home while the logo
  // is up (lib/home-data.ts), so this paints on mount instead of a skeleton.
  const { data, error, loading, refreshing, refresh } = useFetch<HomeData>(loadHomeData, {
    cacheKey: HOME_CACHE_KEY,
  });

  const home = data?.home;
  const dashboard = data?.dashboard;

  /**
   * The rail's rows. A brand's own list is filtered to `live` — a draft or an
   * expired campaign is not something to "discover", and drafts in particular
   * are visible to nobody else, so surfacing them in a discovery rail teaches
   * the wrong thing about what the section is.
   */
  const railCampaigns = (data?.campaigns ?? [])
    .filter((c) => !c.status || c.status === 'live')
    .slice(0, 8);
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
  const series = home?.series ?? null;
  const reach = home?.reach ?? null;
  const money = home?.money ?? null;
  const funnel = analytics?.funnel;

  /** Quiet projects, by id — a mark on the project's own card. */
  const stalledDays = new Map((analytics?.stalled ?? []).map((s) => [s.id, s.idle_days]));

  const rank = isCreator ? followerRank(home?.public_profile?.follower_rank) : null;
  const hiddenSocials = isCreator
    ? (home?.public_profile?.unverified_socials ?? []).filter((k) => k !== 'instagram')
    : [];

  // Decisions that live outside a project, most urgent first. The order is the
  // screen's order: the first one leads Home when no project is waiting.
  const reviewItems: InboxItem[] = [
    counts?.awaiting_me
      ? {
          key: 'awaiting',
          icon: <Handshake size={20} color={t.color.content} />,
          count: counts.awaiting_me,
          title: `${counts.awaiting_me} ${counts.awaiting_me === 1 ? 'proposal' : 'proposals'} to review`,
          body: 'Accept the terms or send changes.',
          button: 'Review terms',
          onPress: () => router.push('/projects'),
        }
      : null,
    counts?.pending_requests
      ? {
          key: 'requests',
          icon: <Inbox size={20} color={t.color.content} />,
          count: counts.pending_requests,
          title: `${counts.pending_requests} collaboration ${counts.pending_requests === 1 ? 'request' : 'requests'}`,
          body: isCreator ? 'A brand wants to work with you.' : 'Waiting for your reply.',
          button: 'See requests',
          onPress: () => router.push('/requests'),
        }
      : null,
    unreadMessages
      ? {
          key: 'messages',
          icon: <MessageCircle size={20} color={t.color.content} />,
          count: unreadMessages,
          title: `${unreadMessages} unread ${unreadMessages === 1 ? 'message' : 'messages'}`,
          body: 'Someone is waiting on a reply.',
          button: 'Open messages',
          onPress: () => router.push('/messages'),
        }
      : null,
    // Only when there is genuinely something to DO — i.e. the bio-link proof is
    // still missing. Someone who already did it during signup gets the progress
    // card below instead of being sent back to a finished task.
    isCreator && nudge === 'action'
      ? {
          key: 'verify',
          icon: <BadgeCheck size={20} color={t.color.content} />,
          count: 1,
          title: 'Verify your Instagram',
          body: 'Brands cannot see it until you do. We never ask for a password.',
          button: 'Get verified',
          onPress: () => router.push('/verification'),
        }
      : null,
    // Instagram has its own row above.
    hiddenSocials.length > 0
      ? {
          key: 'verify-socials',
          icon: <BadgeCheck size={20} color={t.color.content} />,
          count: hiddenSocials.length,
          title:
            hiddenSocials.length === 1
              ? `Verify your ${socialNetwork(hiddenSocials[0])?.label ?? 'account'}`
              : `Verify ${hiddenSocials.length} accounts`,
          body: `Brands cannot see ${hiddenSocials.length === 1 ? 'it' : 'them'} until you do.`,
          button: 'Verify',
          onPress: () => router.push('/social-accounts'),
        }
      : null,
  ].filter(Boolean) as InboxItem[];

  // ── Chart series ────────────────────────────────────────────────
  const trendSource = dashboard?.earnings_trend ?? dashboard?.weekly_spend ?? [];
  /**
   * Six calendar months for the money card. Older backends ignore ?range and
   * send no per-brand buckets; the weekly series stands in there. (`spend`, not
   * `amount`, is the business route's key — reading only `amount` drew NaN
   * bars for every brand.)
   */
  const moneyTrend: TrendPoint[] = dashboard?.earnings_by_brand?.length
    ? dashboard.earnings_by_brand.map((row) => ({
        label: String(row.period ?? ''),
        value: Object.entries(row).reduce(
          (sum, [k, v]) => (k === 'period' ? sum : sum + (Number(v) || 0)),
          0,
        ),
      }))
    : trendSource.map((w) => ({
        label: w.week,
        value: Number(('spend' in w ? w.spend : undefined) ?? w.amount) || 0,
      }));
  const pipelineValue = dashboard?.stats?.pipeline_value ?? 0;

  /**
   * Settled money is only meaningful once something has settled. Until then the
   * dashboard's trend is agreed budgets wearing an "earnings" label, and this
   * card says which of the two it is showing rather than quietly conflating
   * money that arrived with money that was promised.
   */
  const hasSettled = money?.settled_payments_exist ?? false;

  const pendingTotal = reviewItems.reduce((sum, i) => sum + i.count, 0);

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
    pendingTotal > 0;

  const firstRun = !!home && yourMove.length === 0 && !hasAnyActivity;

  const pub = home?.public_profile ?? null;
  const setupSteps = buildSetupSteps({
    isCreator,
    // Business accounts have no bio; their equivalent "did you fill this in"
    // signal is the industry they picked at signup.
    hasBio: isCreator ? !!pub?.bio : !!pub?.industry,
    hasNiche: (pub?.niche?.length ?? 0) > 0,
    hasSocial: !!pub?.instagram_handle || !!pub?.youtube_handle,
    verified: verification?.badge ?? false,
    approved: (pub?.approval_status ?? 'approved') === 'approved',
    hasActivity: hasAnyActivity,
  });
  const showSetup = firstRun && setupSteps.some((s) => !s.done);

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

  // ── What leads, and what follows ────────────────────────────────
  const lead = yourMove[0] ?? null;
  const leadItem = lead ? null : (reviewItems[0] ?? null);
  const otherItems = leadItem ? reviewItems.slice(1) : reviewItems;

  // Your move first, then the ones with a partner. The lead card's project is
  // left out: the same project twice on one screen reads as two projects.
  const railProjects: RailProject[] = [
    ...yourMove.slice(1),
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

  const facts: InsightFact[] = isCreator
    ? [
        ...(attention?.business_viewers != null
          ? [
              {
                key: 'brands',
                label: 'Brands looked',
                value: attention.business_viewers,
                onPress: () => router.push('/profile-viewers' as never),
              },
            ]
          : []),
        {
          key: 'requests',
          label: 'Requests',
          value: funnel?.received ?? 0,
          note: funnel?.accept_rate != null ? `${funnel.accept_rate}% accepted` : undefined,
          onPress: () => router.push('/requests'),
        },
        {
          key: 'completed',
          label: 'Completed',
          value: counts?.completed ?? 0,
          onPress: () => router.push('/projects'),
        },
      ]
    : [
        {
          key: 'awaiting',
          label: 'Awaiting reply',
          value: counts?.awaiting_them ?? 0,
          onPress: () => router.push('/requests'),
        },
        {
          key: 'active',
          label: 'Active',
          value: counts?.ongoing ?? 0,
          onPress: () => router.push('/projects'),
        },
        {
          key: 'completed',
          label: 'Completed',
          value: counts?.completed ?? 0,
          onPress: () => router.push('/projects'),
        },
      ];

  // Entrance ordering. One running counter rather than hard-coded indices, so
  // a section that does not render does not leave a hole in the stagger — the
  // cards that DO appear arrive back-to-back regardless of which ones those are.
  let step = 0;
  const nextStep = () => step++;

  return (
    <Screen padded={false} style={{ backgroundColor: t.color.surfaceCard }}>
      <HomeHeader
        name={home?.profile.name ?? profile?.name ?? null}
        greeting={greeting()}
        isCreator={isCreator}
        unread={unreadNotifications}
      />

      {/* Unapproved businesses land here first, so this is where web's shell
          banner belongs. Renders nothing for everyone else. */}
      <ApprovalBanner />

      {/* The badge is granted by a background pipeline, usually while the app
          is shut. Home is the first place its owner comes back to, so it is
          where the news gets delivered — once. */}
      <VerifiedCelebration
        visible={nudge === 'celebrate'}
        name={(home?.profile.name ?? profile?.name ?? '').trim().split(/\s+/)[0] || null}
        onDismiss={() => {
          markCelebrated();
          // Said here once already; the Verified badge must not say it again.
          markLevelUpSeen({ badges: ['verified'] });
        }}
        onSeeProfile={() => {
          markCelebrated();
          markLevelUpSeen({ badges: ['verified'] });
          router.push('/profile');
        }}
      />

      <AppRatingPrompt blocked={nudge === 'celebrate'} />

      <ScreenScroll
        refreshing={refreshing}
        onRefresh={() => {
          void refreshLevelUp();
          return refresh();
        }}
      >
        {loading ? (
          <HomeSkeleton />
        ) : error ? (
          <ErrorState message={error} onRetry={refresh} />
        ) : (
          <>
            {firstRun ? <FirstRunHeadline isCreator={isCreator} /> : null}

            {/* ── Today's star and the days in a row ───────────────── */}
            {isCreator && playing ? (
              <Appear index={nextStep()}>
                <StreakCard />
              </Appear>
            ) : null}

            {/* ── The first time something happened ─────────────────── */}
            {/* Above everything, including the setup card: this is news, and
                the setup card is a chore. Fires at most four times in an
                account's life — see lib/use-first-milestone.ts. */}
            {milestone ? (
              <Appear index={nextStep()}>
                <HomeMilestoneCard milestone={milestone} onAcknowledge={acknowledge} />
              </Appear>
            ) : null}

            {/* ── Day one: progress, not absence ────────────────────── */}
            {/* First on the screen and above everything else, because on a
                brand-new account it is the only card with anything in it.
                See the note at the top of home-setup-card.tsx. */}
            {showSetup ? (
              <Appear index={nextStep()}>
                <HomeSetupCard steps={setupSteps} isCreator={isCreator} />
              </Appear>
            ) : null}

            {/* ── The next move ─────────────────────────────────────── */}
            {lead ? (
              <Appear index={nextStep()}>
                <YourMoveHero
                  projectId={lead.id}
                  action={lead.next_action}
                  title={lead.title}
                  partner={lead.partner ?? 'Partner'}
                  stageLabel={humanizeStage(lead.current_stage)}
                  stageIndex={stageProgress(lead.current_stage, lead.flow_key).index}
                  stageTotal={stageProgress(lead.current_stage, lead.flow_key).total}
                  idleDays={stalledDays.get(lead.id)}
                  onPress={() => router.push(`/projects/${lead.id}`)}
                  theirSignoffAt={lead.signoff?.theirs_at ?? null}
                  // Sign off right here when that's all the step is. Payment
                  // stages open only on a capture Razorpay confirms, so they
                  // always go through the project. Already signed (both sides,
                  // stuck un-advanced) also goes there: a second sign-off is
                  // one the server would refuse.
                  onSignOff={
                    isMutualSignoffStage(lead.current_stage, flowOf(lead)) &&
                    !['advance_payment', 'final_payment', 'quick_payment'].includes(lead.current_stage) &&
                    !lead.signoff?.mine_at
                      ? async () => {
                          const res = await endpoints.updateProject(lead.id, {
                            action: 'signoff',
                            stage: lead.current_stage,
                          });
                          if (!res.ok) return res.error;
                          refresh();
                          return null;
                        }
                      : undefined
                  }
                />
              </Appear>
            ) : leadItem ? (
              <Appear index={nextStep()}>
                <NextUpHero
                  title={leadItem.title}
                  body={leadItem.body}
                  icon={leadItem.icon}
                  button={leadItem.button}
                  onPress={leadItem.onPress}
                />
              </Appear>
            ) : hasAnyActivity ? (
              // Only for an account with history: "all caught up" on day one
              // reads as sarcasm. The setup card owns that case.
              <Appear index={nextStep()}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16, paddingVertical: 8 }}>
                  <Image source={TROPHY} contentFit="contain" accessible={false} style={{ width: 72, height: 78 }} />
                  <View style={{ flex: 1, gap: 3 }}>
                    <Txt variant="title2">You're all caught up</Txt>
                    <Txt variant="footnote" tone="muted">
                      {ongoing.length > 0
                        ? 'Your projects are with your partners right now.'
                        : isCreator
                          ? 'No requests waiting. Open campaigns are a good next step.'
                          : 'Nothing is waiting on you.'}
                    </Txt>
                  </View>
                </View>
              </Appear>
            ) : null}

            {/* ── Everything else waiting on a decision ─────────────── */}
            {otherItems.length > 0 ? (
              <Appear index={nextStep()}>
                {/* Under a lead card the rows need no title of their own. */}
                <HomeInbox items={otherItems} />
              </Appear>
            ) : null}

            {/* ── Level, stars and badges ───────────────────────────── */}
            {/* Hidden while something above already asks them to verify: the
                card would be the same request a second time. */}
            {isCreator ? (
              <Appear index={nextStep()}>
                <LevelCard hideStars hideInvite={showSetup || nudge === 'action' || hiddenSocials.length > 0} />
              </Appear>
            ) : null}

            {rank ? (
              <Appear index={nextStep()}>
                <RankCard rank={rank} username={home?.public_profile?.username ?? null} />
              </Appear>
            ) : null}

            {/* ── Verification, once the proof is in ────────────────── */}
            {/* Outside the review queue on purpose: nothing here is waiting on
                the creator, so putting it in the queue would be crying wolf.
                It is status, and it says so. */}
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

            {/* ── Money ─────────────────────────────────────────────── */}
            {/* Skipped entirely on an account with no money story at all. */}
            {hasSettled || pipelineValue > 0 || moneyTrend.some((w) => w.value > 0) ? (
              <Appear index={nextStep()}>
                <HomeMoneyCard
                  months={moneyTrend}
                  isCreator={isCreator}
                  settled={hasSettled}
                  pending={money?.pending ?? 0}
                  inProgress={pipelineValue}
                />
              </Appear>
            ) : null}

            {/* ── Projects ──────────────────────────────────────────── */}
            {railProjects.length > 0 ? (
              <Appear index={nextStep()}>
                <HomeSection
                  title={lead ? 'Other projects' : 'Projects'}
                  action="All projects"
                  onAction={() => router.push('/projects')}
                />
                <HomeProjectsRail
                  projects={railProjects}
                  onOpen={(id) => router.push(`/projects/${id}`)}
                />
              </Appear>
            ) : null}

            {/* ── Who is looking ────────────────────────────────────── */}
            {!firstRun || (attention?.profile_views ?? 0) > 0 ? (
              <Appear index={nextStep()}>
                <HomeSection
                  title="Your profile"
                  action="See profile"
                  onAction={() => router.push('/profile')}
                />
                <HomeInsights
                  views={
                    attention
                      ? {
                          total: attention.profile_views,
                          prior: attention.profile_views_prior,
                          deltaPct: attention.profile_views_delta_pct,
                          days: attention.window_days,
                          series: series?.profile_views ?? null,
                        }
                      : null
                  }
                  facts={facts}
                  emptyViews={
                    isCreator
                      ? 'Share your profile link to get seen.'
                      : 'Creators check your page before replying.'
                  }
                />
              </Appear>
            ) : null}

            {/* ── Where your visitors go ────────────────────────────── */}
            {isCreator && reach && reach.clicks > 0 ? (
              <Appear index={nextStep()}>
                <HomeSection title="Where your visitors go" />
                <Txt variant="footnote" tone="muted" style={{ marginTop: -8, marginBottom: 14 }}>
                  Taps on your public profile, last {reach.window_days} days
                </Txt>
                <HomeVisitors clicks={reach.clicks} people={reach.people} days={reach.window_days} channels={reach.channels} />
              </Appear>
            ) : null}

            {/* ── Campaigns ─────────────────────────────────────────── */}
            {/* The rail when there is something on the board. With nothing on
                it: a card that explains campaigns to someone on day one, a
                one-line row for everyone else. */}
            {railCampaigns.length > 0 ? null : (
              <Appear index={nextStep()}>
                {showSetup ? (
                  <HomeBrowseCampaigns isCreator={isCreator} />
                ) : (
                  <Pressable
                    onPress={() => router.push('/campaigns' as never)}
                    accessibilityRole="button"
                    style={({ pressed }) => ({
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 14,
                      marginTop: t.spacing.xl,
                      opacity: pressed ? 0.5 : 1,
                    })}
                  >
                    <Image source={MEGAPHONE} contentFit="contain" accessible={false} style={{ width: 52, height: 52 }} />
                    <View style={{ flex: 1, gap: 1 }}>
                      <Txt variant="bodyStrong">{isCreator ? 'Browse campaigns' : 'Post a campaign'}</Txt>
                      <Txt variant="footnote" tone="muted">
                        {isCreator ? 'See what brands are looking for.' : 'Let creators come to you.'}
                      </Txt>
                    </View>
                    <ChevronRight size={18} color={t.color.contentMuted} />
                  </Pressable>
                )}
              </Appear>
            )}

            {/* No match score on these cards: nothing in this product can
                compute one. See the note in home-campaigns-rail.tsx. */}
            <HomeCampaignsRail campaigns={railCampaigns} isCreator={isCreator} />

            {isCreator ? (
              <Appear index={nextStep()}>
                <HomeSection title="Browse by topic" />
                <TopicRail
                  // `at` makes a second tap on the same topic a new search.
                  onSelect={(topic) => router.push({ pathname: '/campaigns', params: { q: topic, at: String(Date.now()) } } as never)}
                />
              </Appear>
            ) : null}
          </>
        )}
      </ScreenScroll>
    </Screen>
  );
}
