import { notFound, redirect } from 'next/navigation';
import { headers } from 'next/headers';
import { createRSCClient } from '@/lib/supabase/server-rsc';
import type { Metadata } from 'next';
import { ReportButton } from '@/components/safety/report-dialog';
import { ProfileVisitBeacon } from '@/components/public-profile/visit-beacon';
import EditorialProfile from '@/components/public-profile/editorial/editorial-profile';
import {
  buildCreatorProfileView,
  type RawPublicProfile,
  extractContact,
  resolveMockMode,
} from '@/lib/public-profile/creator-profile';
import {
  loadPublicCreator,
  loadPublicCreatorExtras,
  type PublicCreatorExtras,
} from '@/lib/public-profile/load-public-creator';
import { applyProfileDesignParam } from '@influnet/core';
import { applySectionVisibility } from '@/lib/public-profile/profile-layout-view';
import { originFromHeaders } from '@/lib/site';
import { signedInProfileRedirect } from '@/lib/profile-redirect';
import { profileOrigin } from '@influnet/core';
import { canSee } from '@/lib/entitlements';
import { projectProfileForTier } from '@/lib/public-profile/tier-projection';
import { captureServer } from '@/lib/analytics-server';
import { captureException } from '@/lib/observability';

export async function creatorMetadata({
  params,
}: {
  params: Promise<{ username: string }>;
}): Promise<Metadata> {
  const { username } = await params;
  const profile = await loadPublicCreator(username);
  return profile ? metadataFor(profile) : { title: 'Profile Not Found | Influnet' };
}

export function metadataFor(profile: RawPublicProfile): Metadata {
  const title = `${profile.name} (@${profile.username}) | Influnet`;

  /**
   * The description must NOT be the raw bio.
   *
   * Creators routinely put a booking email and phone number in their bio
   * ("For sponsorships: name@agency.com / 90253…"). Passing it straight through
   * printed those details into <meta name="description"> and og:description —
   * readable in view-source by anyone, gated or not, and served to every search
   * engine that crawls the page.
   *
   * That defeated the `contact` gate entirely, and it was the more serious half
   * of the problem: a paywall leak costs a subscription, publishing a creator's
   * personal phone number to Google costs them a lot more. `extractContact`
   * already knows how to find those details — `rest` is the same bio with them
   * removed, which is exactly what belongs in a public summary.
   */
  const bioWithoutContact = extractContact(profile.bio ?? '').rest;
  const description =
    (profile.headline || bioWithoutContact || '').replace(/\s+/g, ' ').trim() ||
    `Check out ${profile.name}'s creator profile on Influnet.`;

  return {
    title,
    description,
    openGraph: { title, description, images: profile.avatarUrl ? [profile.avatarUrl] : [] },
  };
}

/** The page's data before the plan gate, with the owner's hidden sections removed. */
export function creatorView(
  profile: RawPublicProfile,
  extras: PublicCreatorExtras,
  { origin, useMock }: { origin: string; useMock: boolean },
) {
  const { instagram, youtube, reviews, portfolio, visibility, socials, autoCollaborations } = extras;
  const view = buildCreatorProfileView(profile, {
    useMock, instagram, youtube, reviews, origin, autoCollaborations, portfolio, socials,
  });
  /**
   * Gated here, not inside buildCreatorProfileView. The owner's toggle hides
   * three CONTENT sections, not the numbers derived alongside them — follower
   * count, engagement rate and audience split come off the same Instagram/
   * YouTube snapshots and stay visible even with "Recent posts" switched off.
   * Stripping the arrays after the view is built keeps that distinction
   * without threading a visibility flag through every stat computation.
   */
  applySectionVisibility(view, visibility);
  return view;
}

export function signedOutCta(creatorUserId: string) {
  return {
    ctaHref: `/signup?next=${encodeURIComponent(`/dashboard/requests/new?to=${creatorUserId}`)}`,
    ctaLabel: 'Send a request',
  };
}

export async function CreatorProfile({
  params,
  searchParams,
}: {
  params: Promise<{ username: string }>;
  searchParams: Promise<{ mock?: string; app?: string; design?: string; customize?: string }>;
}) {
  const [{ username }, sp] = await Promise.all([params, searchParams]);
  const embedded = sp?.app === '1';
  const profile = await loadPublicCreator(username, embedded);
  if (!profile) notFound();
  // profileId is guaranteed string from here — userId is marked optional in the type
  // but the RPC always populates it. Bail out defensively if somehow it is missing.
  if (!profile.userId) notFound();

  // Viewer (for owner detection + CTA).
  const rsc = await createRSCClient();
  const {
    data: { user },
  } = await rsc.auth.getUser();
  const viewerRes = user
    ? await rsc.from('profiles').select('role').eq('id', user.id).single()
    : { data: null };
  const viewerRole = (viewerRes.data as { role: string } | null)?.role;
  const isOwner = !!user && user.id === profile.userId;

  // A shared link opened by a signed-in visitor still shows influnet.io/<username>
  // (signed-out visitors are moved by proxy.ts). Login and the dashboard stay on the app.
  if (user) {
    const h = await headers();
    const to = signedInProfileRedirect({
      username,
      host: h.get('x-forwarded-host') ?? h.get('host'),
      referer: h.get('referer'),
      params: sp as Record<string, string | undefined>,
    });
    if (to) redirect(to);
  }

  // Record the view (fire-and-forget). The RPC is authenticated-only and
  // records the CALLER's own auth.uid(), so this must run on `rsc` (carries
  // the visitor's session) rather than the plain anon client, and only when
  // there's a real signed-in visitor who isn't the profile's owner — a
  // logged-out visit or the owner viewing their own page is never counted.
  if (user && !isOwner) {
    // rsc.rpc()'s Database generic doesn't resolve custom Functions entries
    // cleanly through @supabase/ssr's createServerClient (same friction as
    // the get_creator_collaborations call in dashboard/profile/page.tsx).
    // supabase-js resolves (never rejects) on a database error, so the error
    // must be read off the result. Discarding it hid a 42P10 on every call
    // for three months (migration 199).
    (rsc.rpc as any)('record_profile_view', { p_influencer_user_id: profile.userId }).then(
      ({ error }: { error: unknown }) => {
        if (error) captureException(error, { tags: { route: '[username]', step: 'record_profile_view' } });
      },
      (e: unknown) => captureException(e, { tags: { route: '[username]', step: 'record_profile_view' } }),
    );
    captureServer('creator_profile_viewed', user.id, { viewer_role: viewerRole ?? null });
  }

  // Primary CTA. Anonymous visitors land on the entry screen (sign in OR sign
  // up) rather than straight into business signup — a returning brand may
  // already have an account and just needs to sign in.
  // Straight to the request form after signing up or logging in — not back to
  // this profile, where they would have to find the button a second time.
  let { ctaHref, ctaLabel } = signedOutCta(profile.userId);
  if (isOwner) {
    ctaHref = '/dashboard/settings';
    ctaLabel = 'Edit profile';
  } else if (user && viewerRole === 'business_owner') {
    // Check if this business already has a pending request or active project with this creator.
    const [collabRes, projectRes] = await Promise.all([
      rsc
        .from('collab_requests')
        .select('id, status')
        .eq('from_user_id', user.id)
        .eq('to_user_id', profile.userId)
        .in('status', ['pending', 'accepted'])
        .maybeSingle(),
      rsc
        .from('campaign_projects')
        .select('id')
        .or(
          `and(owner_user_id.eq.${user.id},counterparty_user_id.eq.${profile.userId}),and(owner_user_id.eq.${profile.userId},counterparty_user_id.eq.${user.id})`
        )
        .maybeSingle(),
    ]);

    const existingProject = projectRes.data as { id: string } | null;
    const existingCollab  = collabRes.data  as { id: string; status: string } | null;

    if (existingProject) {
      // Already working together — take them straight to the project.
      ctaHref  = `/dashboard/projects/${existingProject.id}`;
      ctaLabel = 'View project';
    } else if (existingCollab?.status === 'pending') {
      // Request has been sent but not yet accepted.
      ctaHref  = '/dashboard/requests';
      ctaLabel = 'Request sent';
    } else {
      // No prior relationship — standard "Work with me" flow.
      ctaHref = `/dashboard/requests/new?to=${profile.userId}`;
    }
  } else if (user && viewerRole === 'influencer') {
    // Creator → creator: a peer collaboration request (metered on Free).
    ctaHref = `/dashboard/requests/new?to=${profile.userId}`;
    ctaLabel = 'Request to collaborate';
  } else if (user) {
    ctaHref = '/dashboard';
    ctaLabel = 'Back to dashboard';
  }

  // Canonical origin for the shareable profile URL — derived from the real
  // request host so it works across preview/prod domains, falling back to the
  // configured public app URL.
  const hdrs = await headers();
  const origin = profileOrigin(originFromHeaders(hdrs));

  const extras = await loadPublicCreatorExtras(profile.userId, embedded);
  const { layout, collaborationStats, ownerIsPro, levelUp } = extras;

  const view = creatorView(profile, extras, { origin, useMock: resolveMockMode(sp.mock) });

  /**
   * Plan gate. This page is PUBLIC and anonymous, which makes it the one that
   * matters most: gating only /api/creators/[username] would have left signing
   * out as a one-click bypass of the entire paywall.
   *
   * So the rule is by capability, not by whether someone is signed in:
   *   • anonymous          → Free view (and it must stay that way — this page
   *                          is indexed, and serving richer HTML to a crawler
   *                          than to a human is cloaking)
   *   • signed-in Free     → Free view
   *   • signed-in Pro      → full view
   *   • the creator        → full view, always. Charging the supply side to
   *                          look at its own audience data is the one thing a
   *                          two-sided marketplace must not do.
   *
   * The projection REMOVES the fields rather than blanking them. `data` is a
   * prop on a client component, so Next serialises it into the RSC payload in
   * the HTML — a value left on the object is readable in view-source no matter
   * what the component chooses to render.
   */
  const canSeeAudience =
    isOwner || (!!user && (await canSee({ supabase: rsc as any, user }, 'profile.audience')).allowed);
  const viewForViewer = projectProfileForTier(view, canSeeAudience);

  return (
    <>
      <EditorialProfile
        data={viewForViewer}
        // The app's editor previews unpublished designs through `design`
        // (designs only — see applyProfileDesignParam). The web owner already
        // previews in place, so it is honoured for the embedded page alone.
        layout={embedded ? applyProfileDesignParam(layout, sp?.design) : layout}
        isOwner={isOwner}
        startCustomizing={isOwner && sp?.customize === '1'}
        isPro={ownerIsPro}
        ctaHref={ctaHref}
        ctaLabel={ctaLabel}
        collaborationStats={collaborationStats}
        levelUp={levelUp}
        embedded={embedded}
      />
      {/* Profile views (migration 205). Not the owner, and not the mobile app's
          own embed, which is how a creator previews their page. */}
      {!isOwner && !embedded && <ProfileVisitBeacon username={username} />}
      {/* Report or block: only for a signed-in viewer who is not the owner. The
          app's WebView (embedded) has a native header action for this instead. */}
      {user && !isOwner && !embedded && (
        <ReportButton
          variant="floating"
          className="bottom-[calc(1rem+var(--app-banner-h,0px))] max-sm:bottom-[calc(6rem+var(--app-banner-h,0px))]"
          reportedId={profile.userId}
          reportedName={viewForViewer.name || 'this creator'}
          context={{ kind: 'profile' }}
        />
      )}
    </>
  );
}
