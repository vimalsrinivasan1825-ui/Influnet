import { NextResponse } from 'next/server';
import {
  followerRank,
  projectTurn,
  STAGE_PHASES,
  phaseOf,
  flowOf,
  participantView,
  isMutualSignoffStage,
  stageSignoffAt,
  linkedAudience,
  socialHandleKey,
} from '@influnet/core';
import { withAuth, jsonError } from '@/lib/api';
import { settleAll } from '@/lib/settle';
import { enforceRateLimit } from '@/lib/rate-limit';
import { getInstagramSnapshot } from '@/lib/public-profile/get-instagram-snapshot';
import { getYouTubeSnapshot } from '@/lib/public-profile/get-youtube-snapshot';
import { getOwnCreatorSocials } from '@/lib/public-profile/get-socials';
import { getPublicReviews } from '@/lib/public-profile/get-reviews';
import { parseAudience } from '@/lib/public-profile/creator-profile';
import { hasVerifiedInstagramClaim } from '@/lib/verification-ownership';
import { getProfileReach } from '@/lib/profile-reach';
import { dailySeries, getHomeRollup, getHomeWaiting } from '@/lib/home-rollup';
import {
  AUTO_APPROVE_THRESHOLD,
  OWNERSHIP_KEY,
  scoreBreakdown,
  type Role,
  type VerificationSignals,
} from '@/lib/verification';

/**
 * The Home screen: what needs you, and how the work is actually going.
 *
 * Home answers "what do I do now?" — whose move each project is on, what has
 * gone quiet, and the handful of figures that tell a creator or a brand whether
 * things are trending up. The exhaustive metric breakdown stays on Dashboard,
 * which has its own endpoint.
 */

/** Whole days between a timestamp and now. Negative clock skew reads as 0. */
function daysSince(iso: string | null | undefined): number {
  if (!iso) return 0;
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return 0;
  return Math.max(0, Math.floor((Date.now() - then) / 86_400_000));
}

/**
 * Percentage change, or null when there is no baseline to change from.
 *
 * Null rather than 0 or Infinity on purpose, everywhere in this file: "up 100%"
 * off a base of one, or "0%" off a base of none, are both statements the data
 * does not support, and a card that shows them stops being believed.
 */
function deltaPct(current: number, prior: number): number | null {
  if (prior <= 0) return null;
  return Math.round(((current - prior) / prior) * 100);
}

/** ISO timestamp N days ago — the left edge of a rolling window. */
function daysAgo(n: number): string {
  return new Date(Date.now() - n * 86_400_000).toISOString();
}

/**
 * The funnel a collaboration actually travels, as one strip.
 *
 * Six steps rather than the twelve stages, and rather than the four phases the
 * bar chart uses, because this one starts BEFORE a project exists: the honest
 * first step is an inbound request that hasn't become anything yet. Phases
 * can't express that — there is no stage for "someone asked".
 */
const PIPELINE_STEPS = [
  { key: 'requests', label: 'Requests' },
  { key: 'setup', label: 'Setup' },
  { key: 'production', label: 'Creating' },
  { key: 'review', label: 'Review' },
  { key: 'payment', label: 'Payment' },
  { key: 'completed', label: 'Completed' },
] as const;
export async function GET(req: Request) {
  try {
    const auth = await withAuth(req);
    if (!auth.ok) return auth.res;
    const { supabase, user, role } = auth;

    // Rate limit: home is a heavy endpoint with multiple queries and external
    // API calls (Instagram/YouTube snapshots).
    const limited = await enforceRateLimit(req, {
      bucket: 'home:view', limit: 30, windowMs: 60_000, key: user.id,
    });
    if (limited) return limited;

    const isCreator = role === 'influencer';

    // Everything that only needs the caller's id, asked for at once. These used
    // to run one after another: about a dozen trips to the database in a row
    // before Home could answer. Payments is the one read that has to wait,
    // because it needs the project ids.
    const [
      [{ data: profile }, { data: lastCheck }, ownershipVerified, roleProfileRes, { data: projects }],
      [ig, yt, revs, collabs, rollup, reach, ownSocials, rankRes, waiting, bioLineRes],
    ] = await Promise.all([
      Promise.all([
        supabase
          .from('profiles')
          .select('name, location, verification_status, verified_badge')
          .eq('id', user.id)
          .maybeSingle(),
        supabase
          .from('verification_checks')
          .select('status, ai_score, ai_signals, created_at')
          .eq('user_id', user.id)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
        hasVerifiedInstagramClaim(supabase, user.id, role as Role),
        isCreator
          ? supabase
              .from('influencer_profiles')
              .select('username, bio, niche, instagram_handle, youtube_handle, instagram_followers, youtube_subscribers, audience_demographics')
              .eq('user_id', user.id)
              .maybeSingle()
          : role === 'business_owner'
            ? // Through the RPC, never a direct select: `authenticated` has column
              // grants on business_profiles for only four columns (migration 053),
              // and naming username/logo_url here failed the whole query — every
              // brand's Home card rendered empty.
              supabase.rpc('get_own_business_profile')
            : Promise.resolve({ data: null }),
        // Work in flight. 'pending_acceptance' rows are un-agreed terms, never
        // live work — see lib/project-status.ts.
        supabase
          .from('campaign_projects')
          .select(`
            id, title, status, current_stage, flow_key, budget, created_at, updated_at, stage_progress,
            owner_user_id, counterparty_user_id,
            owner:profiles!campaign_projects_owner_user_id_fkey(id, name),
            counterparty:profiles!campaign_projects_counterparty_user_id_fkey(id, name)
          `)
          .or(`owner_user_id.eq.${user.id},counterparty_user_id.eq.${user.id}`)
          .neq('status', 'pending_acceptance')
          .order('updated_at', { ascending: false }),
      ]),
      // None of these is load-bearing: Home renders with any of them missing, so
      // a throw in one must not cost the others. The first four are what a brand
      // sees on the creator's public page, read from the same sources so the two
      // never disagree.
      settleAll(
        [
          isCreator ? getInstagramSnapshot(user.id, supabase) : Promise.resolve(null),
          isCreator ? getYouTubeSnapshot(user.id, supabase) : Promise.resolve(null),
          isCreator ? getPublicReviews(user.id) : Promise.resolve(null),
          // Cast: the RPC (migration 067) is newer than the generated types.
          isCreator
            ? (supabase.rpc as any)('get_creator_collaborations', { p_user_id: user.id })
            : Promise.resolve(null),
          getHomeRollup(supabase),
          isCreator ? getProfileReach(supabase) : Promise.resolve(null),
          isCreator ? getOwnCreatorSocials(user.id) : Promise.resolve(null),
          isCreator ? (supabase.rpc as any)('get_creator_rank', { p_user_id: user.id }) : Promise.resolve(null),
          getHomeWaiting(supabase, user.id),
          // On its own: a database without migration 223 loses this, not Home.
          isCreator
            ? (supabase as any).from('social_snapshots').select('handle, bio_has_line').eq('user_id', user.id).eq('platform', 'instagram').maybeSingle()
            : Promise.resolve(null),
        ],
        {
          route: '/api/home',
          labels: ['instagram', 'youtube', 'reviews', 'past_collaborations', 'rollup', 'reach', 'socials', 'rank', 'waiting', 'bio_line'],
        },
      ),
    ]);

    // ── Verification, in enough detail for Home to say something useful ──────
    //
    // Home used to know one bit: badge or no badge. So a creator who had proved
    // ownership during signup and was sitting in review on follower count was
    // greeted by "Verify your Instagram — takes about a minute", pointing at a
    // job they had already done. The three states below are genuinely different
    // and deserve different words: nothing proven yet (real action), proven and
    // scoring (progress, no action), verified (a moment worth marking).
    const signals = (lastCheck?.ai_signals ?? null) as VerificationSignals | null;
    const checklist =
      signals && Object.keys(signals).length > 0
        ? scoreBreakdown(role as Role, signals).map((item) =>
            // Same override as GET /api/verification, same reason: the claim is
            // the fact, the stored signal is only a photograph of when the
            // pipeline last ran.
            item.key === OWNERSHIP_KEY && ownershipVerified ? { ...item, met: true } : item,
          )
        : null;

    const verification = {
      status: profile?.verification_status ?? 'unverified',
      badge: !!profile?.verified_badge,
      ownership_verified: ownershipVerified,
      score: lastCheck?.ai_score ?? null,
      threshold: AUTO_APPROVE_THRESHOLD,
      checked_at: lastCheck?.created_at ?? null,
      checklist,
    };

    // Public identity differs by role: a creator's is their /c/ page and
    // audience numbers, a brand's is their /b/ page and company details.
    let publicProfile: Record<string, unknown> = {};
    let publicPath: string | null = null;
    // The captured Instagram snapshot powers the audience numbers and the post
    // thumbnails — the same source the public page renders from, so Home shows
    // what a brand actually sees rather than a parallel set of figures.
    let social: Awaited<ReturnType<typeof getInstagramSnapshot>> = null;
    let youtube: Awaited<ReturnType<typeof getYouTubeSnapshot>> = null;
    let reviews: Awaited<ReturnType<typeof getPublicReviews>> = null;
    let audience: ReturnType<typeof parseAudience> = null;
    let pastCollaborations: string[] = [];

    if (role === 'influencer') {
      const infl = roleProfileRes.data;

      publicPath = infl?.username ? `/${infl.username}` : null;

      social = ig;
      youtube = yt;
      reviews = revs;
      audience = parseAudience((infl as any)?.audience_demographics ?? null);
      pastCollaborations = Array.isArray(collabs?.data) ? (collabs.data as string[]) : [];

      publicProfile = {
        username: infl?.username ?? null,
        bio: infl?.bio ?? null,
        niche: infl?.niche ?? [],
        instagram_handle: infl?.instagram_handle ?? null,
        youtube_handle: infl?.youtube_handle ?? null,
        // Prefer the live snapshot; fall back to the self-reported figure.
        instagram_followers: social?.followerCount ?? infl?.instagram_followers ?? null,
        youtube_subscribers: youtube?.subscriberCount ?? infl?.youtube_subscribers ?? null,
        // Every account they have linked, added up. Their own screens only.
        total_followers: linkedAudience(ownSocials ?? [], {
          instagram: infl?.instagram_handle ? social?.followerCount ?? infl.instagram_followers : null,
          youtube: infl?.youtube_handle ? youtube?.subscriberCount ?? infl.youtube_subscribers : null,
        }),
        verified_badge: profile?.verified_badge ?? false,
        // Read, proven, and without our line. Unknown is false: nobody is asked
        // for something we have not looked for.
        bio_line_missing:
          ownershipVerified &&
          bioLineRes?.data?.bio_has_line === false &&
          socialHandleKey('instagram', bioLineRes.data.handle) === socialHandleKey('instagram', infl?.instagram_handle),
        // 1, 5 or 10: top percent by Instagram followers (migration 215).
        follower_rank: followerRank(rankRes?.data),
        // Every account they have linked, biggest first: Home's socials card.
        connected_socials: (ownSocials ?? []).map((s) => ({ platform: s.platform, followers: s.followers })),
        // Accounts brands cannot see until the creator proves they are theirs.
        unverified_socials: (ownSocials ?? []).filter((s) => !s.verified).map((s) => s.platform),
        avatar_url: social?.profilePicUrl ?? null,
      };
    } else if (role === 'business_owner') {
      const biz = roleProfileRes.data as {
        username?: string | null;
        company_name?: string | null;
        industry?: string | null;
        website?: string | null;
        logo_url?: string | null;
        approval_status?: string | null;
      } | null;

      publicPath = biz?.username ? `/b/${biz.username}` : null;
      publicProfile = {
        username: biz?.username ?? null,
        company_name: biz?.company_name ?? null,
        industry: biz?.industry ?? null,
        website: biz?.website ?? null,
        logo_url: biz?.logo_url ?? null,
        approval_status: biz?.approval_status ?? null,
      };
    }

    const all = projects ?? [];
    const ongoing = all.filter((p: any) => p.status === 'active');
    const completed = all.filter((p: any) => p.status === 'completed');

    // Which side of the deal the caller is on decides whose move it is: the
    // owner is always the paying brand, the counterparty the creator.
    const ongoingRows = ongoing.map((p: any) => {
      const side = p.owner_user_id === user.id ? 'business' : 'creator';
      const flow = flowOf(p);
      const { turn, action } = projectTurn({
        stage: p.current_stage,
        side,
        stageProgress: p.stage_progress,
        flow,
      });

      return {
        id: p.id,
        title: p.title,
        status: p.status,
        current_stage: p.current_stage,
        flow_key: p.flow_key ?? 'full',
        budget: p.budget,
        updated_at: p.updated_at,
        // Null embed after migration 161 means the other party deleted their
        // account — ship the shared "Deleted account" label, never a blank.
        partner:
          participantView(
            side === 'business' ? p.counterparty_user_id : p.owner_user_id,
            side === 'business' ? p.counterparty : p.owner,
          ).name,
        // "Whose move is it" — the one thing Home needs and never had. Computed
        // here rather than on the client because it reads stage_progress, which
        // is far too heavy to ship to a phone for every project.
        my_side: side,
        turn,
        next_action: action,
        // The current stage's sign-off state, so Home can offer slide-to-sign-off
        // on the project itself instead of a tap into it. Null on a stage that
        // leaves by another exit (review fork, revisions, completion) — those
        // keep their own controls inside the project.
        signoff: isMutualSignoffStage(p.current_stage, flow)
          ? {
              mine_at: stageSignoffAt(p.stage_progress, p.current_stage, side),
              theirs_at: stageSignoffAt(
                p.stage_progress,
                p.current_stage,
                side === 'business' ? 'creator' : 'business',
              ),
            }
          : null,
        // Days since anything happened on this project. The single most useful
        // number for "what should I chase today" — a stage nobody has touched
        // in a fortnight is the thing quietly killing a collaboration.
        idle_days: daysSince(p.updated_at),
      };
    });

    // ── Analytics ───────────────────────────────────────────────────
    // Everything below is derived from rows already fetched above. Home
    // deliberately does not run a second wave of aggregate queries: it is the
    // first screen after launch and its budget is one round trip.

    const monthWindow = (monthsAgo: number) => {
      const start = new Date();
      start.setMonth(start.getMonth() - monthsAgo, 1);
      start.setHours(0, 0, 0, 0);
      const end = new Date(start);
      end.setMonth(end.getMonth() + 1);
      return { start, end };
    };

    /**
     * Value of work COMPLETED in a window. Completion is the honest revenue
     * event on both sides: a budget agreed in January and delivered in March is
     * March's money, and `updated_at` on a completed project is when it closed.
     */
    const completedValueIn = (start: Date, end: Date) =>
      completed
        .filter((p: any) => {
          const d = new Date(p.updated_at);
          return d >= start && d < end;
        })
        .reduce((sum: number, p: any) => sum + (Number(p.budget) || 0), 0);

    const thisMonth = monthWindow(0);
    const lastMonth = monthWindow(1);
    const monthCurrent = completedValueIn(thisMonth.start, thisMonth.end);
    const monthPrevious = completedValueIn(lastMonth.start, lastMonth.end);

    // Percentage change is meaningless against a zero baseline — "up ∞%" from
    // one completed project is not insight. Null tells the UI to show the
    // figure without a delta rather than invent one.
    const monthDeltaPct =
      monthPrevious > 0 ? Math.round(((monthCurrent - monthPrevious) / monthPrevious) * 100) : null;

    const valuedProjects = [...ongoing, ...completed].filter((p: any) => Number(p.budget) > 0);
    const avgDealSize = valuedProjects.length
      ? Math.round(
          valuedProjects.reduce((sum: number, p: any) => sum + Number(p.budget), 0) /
            valuedProjects.length,
        )
      : null;

    // Where live work is piling up, in the four phases rather than 12 stages.
    const phaseCounts = new Map<string, number>(STAGE_PHASES.map((p) => [p, 0]));
    for (const p of ongoing) {
      const phase = phaseOf(p.current_stage);
      if (phase) phaseCounts.set(phase, (phaseCounts.get(phase) ?? 0) + 1);
    }

    /**
     * Stalled work, worst first. Seven days is the threshold because the
     * pipeline has stages that legitimately take a while (a shoot, an edit) but
     * none where a week of total silence is healthy.
     */
    const stalled = (ongoingRows as { id: string; title: string; partner: string | null; idle_days: number; turn: string }[])
      .filter((p) => p.idle_days >= 7)
      .sort((a, b) => b.idle_days - a.idle_days)
      .slice(0, 3)
      .map((p) => ({
        id: p.id,
        title: p.title,
        partner: p.partner,
        idle_days: p.idle_days,
        turn: p.turn,
      }));

    // The funnel, counted over every request this user has ever received.
    const requestsReceived = rollup?.requests_received ?? 0;
    const requestsAccepted = rollup?.requests_accepted ?? 0;

    const rate = (num: number, denom: number) =>
      denom > 0 ? Math.round((num / denom) * 100) : null;

    const analytics = {
      month: {
        current: monthCurrent,
        previous: monthPrevious,
        delta_pct: monthDeltaPct,
        label: thisMonth.start.toLocaleDateString('en-IN', { month: 'long' }),
      },
      avg_deal_size: avgDealSize,
      phases: STAGE_PHASES.map((label) => ({ label, value: phaseCounts.get(label) ?? 0 })),
      stalled,
      funnel: {
        received: requestsReceived,
        accepted: requestsAccepted,
        waiting: rollup?.requests_pending ?? null,
        on_hold: rollup?.requests_on_hold ?? null,
        not_opened: rollup?.requests_unread ?? null,
        declined: rollup?.requests_declined ?? null,
        completed: completed.length,
        // Of the requests that came in, how many turned into an agreed deal...
        accept_rate: rate(requestsAccepted, requestsReceived),
        // ...and of those, how many were actually delivered.
        completion_rate: rate(completed.length, requestsAccepted),
      },
    };

    // project_payments is the one read that needs the project ids first.
    const projectIds = all.map((p: any) => p.id);
    const [paymentsRes] = await settleAll(
      [
        projectIds.length
          ? supabase
              .from('project_payments')
              .select('amount, status, paid_at, created_at, project_id')
              .in('project_id', projectIds)
          : Promise.resolve({ data: [], error: null } as any),
      ],
      { route: '/api/home', labels: ['payments'] },
    );

    /**
     * Profile views in the last 30 days against the 30 before, signed-out
     * visitors included (migration 226). Null when they
     * could not be read, which tells the UI to omit the card entirely —
     * distinct from a real zero, which is worth showing.
     */
    const attention = rollup
      ? {
          profile_views: rollup.views_current,
          profile_views_prior: rollup.views_prior,
          profile_views_delta_pct:
            rollup.views_comparable === false ? null : deltaPct(rollup.views_current, rollup.views_prior),
          /** Creator-only; null for a brand, which has no equivalent. */
          business_viewers: isCreator ? rollup.business_viewers : null,
          window_days: 30,
        }
      : null;

    /**
     * Thirty days of daily counts, one array per counter tile.
     *
     * These are what let the "At a glance" tiles show a shape rather than a
     * bare number. A total tells you where you are; the shape tells you which
     * way you're going, and that is the thing someone opens Home to find out.
     *
     * `profile_views` is null — not zero-filled — when the view table could not
     * be read, matching `attention` above: a flat line at zero is a claim that
     * nobody looked, and we do not know that. The other three are always
     * readable, so a genuine run of zeros is a genuine run of zeros.
     *
     * `projects_started` counts creation, `completed` counts closure, because
     * those are the two events with a real date on them. A daily series of "how
     * many were active that day" would need per-day state this endpoint does
     * not have, and guessing it is worse than not drawing it.
     */
    const series = {
      window_days: 30,
      profile_views: rollup?.views_daily ?? null,
      requests: rollup?.requests_daily ?? dailySeries([], 30),
      projects_started: dailySeries(all.map((p: any) => p.created_at), 30),
      completed: dailySeries(completed.map((p: any) => p.updated_at), 30),
    };

    /**
     * Money, in rupees. The ledger stores paise (migration 059) and the rest of
     * this endpoint talks in rupees, so the conversion happens once, here,
     * rather than in two clients that would eventually disagree.
     *
     * `pending` is money a real order exists for and nobody has paid — a
     * 'created' row is written when the gate opens and flipped by the signed
     * webhook. It is deliberately NOT "budget of everything in flight": that is
     * the pipeline figure in the hero, and conflating a signed order with an
     * agreed intention is how a dashboard promises money that isn't coming.
     */
    const paymentRows = ((paymentsRes as any)?.data ?? []) as {
      amount: number;
      status: string;
      paid_at: string | null;
      project_id: string;
    }[];
    const toRupees = (paise: number) => Math.round((paise || 0) / 100);
    const paid = paymentRows.filter((p) => p.status === 'paid');

    /**
     * The most recent settled payment, named. The first-payment milestone card
     * on Home reads this to say "₹X was added to your wallet from <brand>"
     * rather than a fixed string — the amount and the partner have to come from
     * the same row or the two can disagree. `partner` is the OTHER side's name
     * for whichever side the caller is on, matching `ongoingRows` above.
     */
    const lastPaid = [...paid]
      .filter((p) => p.paid_at)
      .sort((a, b) => Date.parse(b.paid_at!) - Date.parse(a.paid_at!))[0];
    const lastPaidProject = lastPaid
      ? all.find((p: any) => p.id === lastPaid.project_id)
      : null;
    const lastPayment = lastPaid
      ? {
          amount: toRupees(lastPaid.amount),
          partner:
          lastPaidProject
            ? participantView(
                lastPaidProject.owner_user_id === user.id
                  ? lastPaidProject.counterparty_user_id
                  : lastPaidProject.owner_user_id,
                lastPaidProject.owner_user_id === user.id
                  ? lastPaidProject.counterparty
                  : lastPaidProject.owner,
              ).name
            : null,
        }
      : null;

    const money = {
      earned: paid.reduce((sum, p) => sum + toRupees(p.amount), 0),
      last_payment: lastPayment,
      pending: paymentRows
        .filter((p) => p.status === 'created')
        .reduce((sum, p) => sum + toRupees(p.amount), 0),
      /**
       * Settled money in three windows, so the card's Week/Month/Year control
       * has something real behind each position. Computed from paid_at — when
       * the money moved, not when the project was agreed.
       */
      windows: (() => {
        const since = (days: number) => {
          const cutoff = Date.parse(daysAgo(days));
          return paid
            .filter((p) => p.paid_at && Date.parse(p.paid_at) >= cutoff)
            .reduce((sum, p) => sum + toRupees(p.amount), 0);
        };
        return { week: since(7), month: since(30), year: since(365) };
      })(),
      /**
       * False when no payment has ever settled through the platform. The
       * dashboard's earnings chart silently falls back to agreed BUDGETS in
       * that case and still calls itself earnings — a creator who has been paid
       * nothing sees a healthy chart. This flag lets the UI relabel it honestly
       * instead of repeating the lie.
       */
      settled_payments_exist: paid.length > 0,
    };

    /** The six-step strip. Counts are live work, plus the two ends of the funnel. */
    const pipeline = PIPELINE_STEPS.map((step) => {
      const count =
        step.key === 'requests'
          ? (rollup?.requests_pending ?? 0)
          : step.key === 'completed'
            ? completed.length
            : ongoing.filter((p: any) => {
                const phase = phaseOf(p.current_stage);
                if (step.key === 'setup') return phase === 'Setup';
                if (step.key === 'production') return phase === 'Production';
                if (step.key === 'review') return phase === 'Review';
                return phase === 'Payment';
              }).length;
      return { key: step.key, label: step.label, count };
    });

    return NextResponse.json({
      role,
      profile: {
        name: profile?.name ?? 'there',
        location: profile?.location ?? null,
        verified: !!profile?.verified_badge,
        verification_status: profile?.verification_status ?? 'unverified',
        verification,
      },
      public_profile: publicProfile,
      public_path: publicPath,
      social: social
        ? {
            followers: social.followerCount,
            posts_count: social.postsCount,
            avg_views: social.avgViews,
            engagement_rate: social.engagementRate,
            fetched_at: social.fetchedAt,
            // Six is a grid decision, not a data one: every kept post now has
            // a cached thumbnail (MAX_THUMBS in lib/social-snapshot.ts), and
            // two rows of three is what the card has room for.
            posts: social.posts.slice(0, 6),
          }
        : null,
      youtube: youtube
        ? {
            subscribers: youtube.subscriberCount,
            avg_views: youtube.avgViews,
            handle: youtube.handle,
            fetched_at: youtube.fetchedAt,
            videos: youtube.videos.slice(0, 6),
          }
        : null,
      // Self-reported demographics, parsed the same way the public page parses
      // them, so the two can never disagree about the split.
      audience,
      // Brands from real completed projects — the wall a visitor sees.
      past_collaborations: pastCollaborations,
      // Momentum, bottlenecks and the funnel. See the derivation above.
      analytics,
      /**
       * Everything below existed in the database and was displayed nowhere.
       * Each is null-able rather than zero-filled: null means "we could not
       * read this" (an environment behind on migrations), zero means "nobody
       * has done this yet", and the UI has different words for the two.
       */
      attention,
      // Per-tile sparkline data. See the derivation above for why each of these
      // costs nothing extra.
      series,
      reach,
      money,
      pipeline,
      reviews,
      ongoing: ongoingRows,
      // The newest proposals and requests by name and amount; counts are below.
      waiting,
      // Finished work, for both roles. Completion used to be a number on a tile
      // and nothing else: neither side could see WHAT they had delivered or with
      // whom, which is the half of the record that has any value afterwards.
      completed: completed.slice(0, 8).map((p: any) => ({
        id: p.id,
        title: p.title,
        budget: p.budget,
        completed_at: p.updated_at,
        partner:
          participantView(
            p.owner_user_id === user.id ? p.counterparty_user_id : p.owner_user_id,
            p.owner_user_id === user.id ? p.counterparty : p.owner,
          ).name,
      })),
      counts: {
        ongoing: ongoing.length,
        completed: completed.length,
        // Active projects sitting on a move only this user can make.
        your_turn: ongoingRows.filter((p: { turn: string }) => p.turn === 'you').length,
        // Terms waiting on somebody: the other half of "what needs me".
        awaiting_me: rollup?.proposals_theirs ?? 0,
        awaiting_them: rollup?.proposals_mine ?? 0,
        pending_requests: (rollup?.requests_pending ?? 0),
      },
    });
  } catch (error: any) {
    return jsonError(500, 'Internal server error', error);
  }
}
