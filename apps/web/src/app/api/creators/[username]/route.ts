import { isInstagramLocked } from '@/lib/creator-setup';
import { NextResponse } from 'next/server';
import { headers } from 'next/headers';
import { withAuth, jsonError } from '@/lib/api';
import { hiddenFromViewer, shareAChat } from '@/lib/test-accounts';
import { resolveProfileLayout } from '@influnet/core';
import {
  buildCreatorProfileView,
  resolveMockMode,
  type RawPublicProfile,
} from '@/lib/public-profile/creator-profile';
import { getInstagramSnapshot } from '@/lib/public-profile/get-instagram-snapshot';
import { getYouTubeSnapshot } from '@/lib/public-profile/get-youtube-snapshot';
import { getPublicReviews } from '@/lib/public-profile/get-reviews';
import { getCreatorPortfolio } from '@/lib/public-profile/get-portfolio';
import { getCreatorSocials } from '@/lib/public-profile/get-socials';
import { getProfileVisibility } from '@/lib/public-profile/get-visibility';
import { getProfileLayout } from '@/lib/public-profile/get-layout';
import { recordProfileVisit } from '@/lib/profile-visits';
import { applySectionVisibility } from '@/lib/public-profile/profile-layout-view';
import { originFromHeaders } from '@/lib/site';
import { profileOrigin } from '@influnet/core';
import { canSee, subscriptionsEnabled } from '@/lib/entitlements';
import { projectProfileForTier } from '@/lib/public-profile/tier-projection';
import { settleAll } from '@/lib/settle';
import { creatorLevelUp } from '@/lib/level-up';
import { captureServer } from '@/lib/analytics-server';
import { captureException } from '@/lib/observability';

// Same view model as /c/[username] (see that page for the canonical, full-page
// version), reshaped as JSON so the topbar search can render a creator's public
// profile in an in-app overlay without navigating away from the dashboard.
export async function GET(
  req: Request,
  { params }: { params: Promise<{ username: string }> },
) {
  const auth = await withAuth(req);
  if (!auth.ok) return auth.res;
  const { supabase, user, role } = auth;

  const { username } = await params;

  const { data: profileData, error } = await supabase.rpc('get_public_influencer', { p_slug: username });
  if (error || !profileData) return jsonError(404, 'Creator not found');
  const profile = profileData as RawPublicProfile;
  if (!profile.userId) return jsonError(404, 'Creator not found');
  // A test account (migration 212) is not there for a real user, unless the two
  // already have a chat: marking someone later must not close the page of a
  // creator the brand is working with (2026-12-28).
  // A creator who has not verified their Instagram is not shown to brands either.
  const hidden = (await hiddenFromViewer(user.id, [profile.userId])).size > 0
    || (role === 'business_owner' && (await isInstagramLocked(profile.userId)));
  if (hidden && !(await shareAChat(supabase, user.id, profile.userId))) {
    return jsonError(404, 'Creator not found');
  }

  const isOwner = user.id === profile.userId;

  // Fire-and-forget, same as the full profile page — only counts real visits
  // from someone other than the creator themselves.
  if (!isOwner) {
    captureServer('creator_profile_viewed', user.id, {}, req);
    // supabase-js resolves (never rejects) on a database error, so read it off
    // the result. Discarding it hid a 42P10 on every call (migration 199).
    (supabase.rpc as any)('record_profile_view', { p_influencer_user_id: profile.userId }).then(
      ({ error }: { error: unknown }) => {
        if (error) captureException(error, { tags: { route: 'creators/[username]', step: 'record_profile_view' } });
      },
      (e: unknown) => captureException(e, { tags: { route: 'creators/[username]', step: 'record_profile_view' } }),
    );
    // The same view for the admin statistics, which read profile_visits.
    void recordProfileVisit({ profileUserId: profile.userId, viewerUserId: user.id, visitorId: null, source: 'influnet' });
  }

  // ctaHref is a web path, used by the web overlay's <Link>. ctaAction is the
  // same decision expressed platform-agnostically, so the mobile app (which has
  // its own routes) can drive the identical restriction without parsing a URL.
  let ctaHref = `/${username}`;
  let ctaLabel = 'View full profile';
  let ctaAction: 'edit' | 'work_with_me' | 'request_sent' | 'view_project' | 'view_only' = 'view_only';
  let ctaProjectId: string | null = null;
  /** They already said yes, so the app offers the chat. Its own field: an old app would draw an unknown ctaAction as a dead button. */
  let canMessage = false;
  if (isOwner) {
    ctaHref = '/dashboard/settings';
    ctaLabel = 'Edit profile';
    ctaAction = 'edit';
  } else if (role === 'business_owner') {
    const [collabRes, projectRes] = await Promise.all([
      supabase
        .from('collab_requests')
        .select('id, status')
        .eq('from_user_id', user.id)
        .eq('to_user_id', profile.userId)
        .in('status', ['pending', 'on_hold', 'accepted'])
        // Newest first: two rows would make maybeSingle() answer with none.
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
      supabase
        .from('campaign_projects')
        .select('id')
        .or(
          `and(owner_user_id.eq.${user.id},counterparty_user_id.eq.${profile.userId}),and(owner_user_id.eq.${profile.userId},counterparty_user_id.eq.${user.id})`,
        )
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);

    const existingProject = projectRes.data as { id: string } | null;
    const existingCollab = collabRes.data as { id: string; status: string } | null;

    canMessage = !!existingProject || existingCollab?.status === 'accepted';
    if (existingProject) {
      ctaHref = `/dashboard/projects/${existingProject.id}`;
      ctaLabel = 'View project';
      ctaAction = 'view_project';
      ctaProjectId = existingProject.id;
    } else if (existingCollab?.status === 'pending' || existingCollab?.status === 'on_hold') {
      ctaHref = '/dashboard/requests';
      ctaLabel = 'Request sent';
      ctaAction = 'request_sent';
    } else {
      ctaHref = `/dashboard/requests/new?to=${profile.userId}`;
      ctaLabel = 'Work with me';
      ctaAction = 'work_with_me';
    }
  }

  const { data: autoCollabs } = await supabase.rpc('get_creator_collaborations', {
    p_user_id: profile.userId,
  });
  const autoCollaborations = Array.isArray(autoCollabs) ? (autoCollabs as string[]) : [];

  // settleAll, not Promise.all: this is a PUBLIC profile, the page a brand
  // judges a creator on. Six independent enrichments, and a throw in any one
  // of them used to 500 the entire profile — so an Instagram rate-limit could
  // make a creator look like they do not exist. Each slot now degrades on its
  // own and the rest of the profile still renders.
  const [instagram, youtube, reviews, portfolio, visibility, layout, collabStats] = await settleAll(
    [
      getInstagramSnapshot(profile.userId),
      getYouTubeSnapshot(profile.userId),
      getPublicReviews(profile.userId),
      getCreatorPortfolio(supabase, profile.userId),
      getProfileVisibility(supabase, profile.userId),
      getProfileLayout(supabase, profile.userId),
      // Migration 113. Counts only — how many brands this creator has actually
      // worked with, and how many of those finished. Follower count says how many
      // people watch; this says whether anyone has hired them, which is the thing
      // a brand is really trying to judge.
      (supabase.rpc as any)('get_collaboration_stats', { p_user_id: profile.userId }),
    ],
    {
      route: '/api/creators/[username]',
      labels: ['instagram', 'youtube', 'reviews', 'portfolio', 'visibility', 'layout', 'collab_stats'],
    },
  );

  const hdrs = await headers();
  const origin = profileOrigin(originFromHeaders(hdrs));

  const data = buildCreatorProfileView(profile, {
    useMock: resolveMockMode(undefined),
    instagram,
    youtube,
    reviews,
    origin,
    autoCollaborations,
    // `?? undefined`: the builder distinguishes "no portfolio" (undefined)
    // from a portfolio, and settleAll yields null when the fetch threw. Both
    // mean "do not render a portfolio", so they collapse to the same thing.
    portfolio: portfolio ?? undefined,
    socials: await getCreatorSocials(supabase, profile.userId),
  });

  // Same gating as /c/[username] (the canonical page) — this route feeds the
  // mobile app's native profile screen and the web search overlay, and both
  // must respect the creator's choice exactly like the full page does.
  applySectionVisibility(data, visibility);
  const { data: email } = await (supabase.rpc as any)('get_public_email', { p_user_id: profile.userId });
  data.publicEmail = typeof email === 'string' ? email : null;

  // Plan gate, applied AFTER the creator's own visibility choices and applied
  // by projection rather than deletion — see lib/public-profile/tier-projection.ts
  // for why the Free view is built from an allow-list.
  //
  // The creator always sees their own profile in full: gating a creator's view
  // of their own audience data would be charging the supply side for looking at
  // itself, which is the one thing a two-sided marketplace must not do.
  const { allowed: canSeeAudience } = isOwner
    ? { allowed: true }
    : await canSee({ supabase, user }, 'profile.audience');
  const payload = projectProfileForTier(data, canSeeAudience);

  // Whether the PROFILE OWNER is a Pro subscriber, for the gold badge. This is
  // the only fact about someone else's plan that is exposed anywhere, and it is
  // a deliberate one — a badge nobody else can see is not worth paying for.
  // `is_pro_public` (migration 115) returns exactly this boolean and nothing
  // else; `current_tier` itself is not callable by `authenticated` precisely so
  // that plan status cannot be enumerated user by user.
  //
  // Returns false rather than null on error: a missing badge is a cosmetic
  // disappointment, a badge shown in error is a false trust signal.
  const { data: ownerIsPro } = subscriptionsEnabled()
    ? await (supabase.rpc as any)('is_pro_public', { p_user: profile.userId })
    : { data: false };

  // RETURNS TABLE gives one row; `null` on a database that hasn't applied 113
  // yet, so the clients treat these counters as optional rather than breaking.
  const statsRow = Array.isArray(collabStats?.data) ? collabStats.data[0] : null;

  return NextResponse.json({
    data: payload,
    isOwner,
    ctaHref,
    ctaLabel,
    ctaAction,
    ctaProjectId,
    canMessage,
    userId: profile.userId,
    isPro: Boolean(ownerIsPro),
    /** Migration 216: level, badges, rating, usual reply time. Null while Level Up is off. */
    levelUp: await creatorLevelUp(profile.userId),
    /** Migration 173. Resolved: every section has a design. */
    layout: layout ?? resolveProfileLayout({}),
    /** False when the viewer got the Free projection — drives the locked panels. */
    canSeeAudience,
    // Kept alongside `data.availability` because the mobile profile screen
    // reads it from the top level.
    availabilityStatus: profile.availabilityStatus ?? null,
    collaborationStats: collabStats?.error || !statsRow ? null : {
      partners: statsRow.partners_total ?? 0,
      projectsTotal: statsRow.projects_total ?? 0,
      projectsActive: statsRow.projects_active ?? 0,
      projectsCompleted: statsRow.projects_completed ?? 0,
      firstCollabAt: statsRow.first_collab_at ?? null,
      lastCollabAt: statsRow.last_collab_at ?? null,
    },
  });
}
