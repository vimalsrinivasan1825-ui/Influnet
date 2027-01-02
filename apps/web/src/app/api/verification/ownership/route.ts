import { after, NextResponse } from 'next/server';
import { privileged } from '@/lib/service-client';
import { withAuth, jsonError } from '@/lib/api';
import { captureServer } from '@/lib/analytics-server';
import { enforceRateLimit } from '@/lib/rate-limit';
import { fetchInstagramProfile, InstagramProviderError } from '@/lib/instagram';
import { getSocialHandler, SocialProviderError } from '@/lib/social';
import { captureInstagramSnapshot, captureSocialSnapshot } from '@/lib/social-snapshot';
import { fetchChannelAbout, refreshYouTubeSnapshot } from '@/lib/youtube';
import { serviceRoleClient } from '@/lib/supabase/service';
import { logger } from '@/lib/logger';
import { PROVE_TRIES, takeCheck, waitResponse } from '@/lib/paid-checks';
import { originFromHeaders } from '@/lib/site';
import {
  normalizeSocialHandle,
  ownershipGuide,
  profileOrigin,
  socialHandleKey,
  socialNetwork,
  type SocialNetwork,
} from '@influnet/core';
import { deliverEmail } from '@/lib/email/policy';
import { profileNames, nameOf } from '@/lib/email/context';
import {
  OWNERSHIP_TTL_SECONDS,
  ownUsername,
  profileMarker,
  profileProvesUsername,
  rescoreAfterOwnership,
} from '@/lib/verification-ownership';
import type { Role } from '@/lib/verification';
import { linkForApp, linkIsBack } from '@/lib/instagram-link';
import { tellLostInstagram } from '@/lib/creator-setup';
import { tellInviteJoined } from '@/lib/brand-invites';

// The confirm step scrapes the live bio (Apify actor ~15s).
export const maxDuration = 60;

// The marker is the creator's own public profile link, which they are expected
// to keep in their bio — so the challenge is not a secret and does not need a
// short fuse. The window only bounds one verification *session*.
//
// profileMarker/bioContainsMarker now live in lib/verification-ownership.ts:
// the verification pipeline has to look for exactly the same string in the
// same way, and two copies of a matcher this fiddly would drift.
const TTL_SECONDS = OWNERSHIP_TTL_SECONDS;
const MAX_ATTEMPTS = 12; // confirm attempts per challenge
const MIN_ATTEMPT_GAP_MS = 8_000; // cooldown between confirm attempts

/** What the live profile said, plus how to keep its numbers once it is proven. */
interface LiveProfile {
  links: string[];
  biography: string | null;
  isPrivate: boolean;
  /** Saves the numbers and posts. Slow for Instagram, so it runs after the answer. */
  capture: (userId: string, handleKey: string) => Promise<unknown>;
}

async function readLive(platform: SocialNetwork, handle: string): Promise<LiveProfile | null> {
  if (platform === 'instagram') {
    const ig = await fetchInstagramProfile(handle);
    return ig && {
      links: ig.externalUrls ?? [],
      biography: null,
      isPrivate: !!ig.isPrivate,
      capture: (userId) => captureInstagramSnapshot(userId, ig),
    };
  }
  if (platform === 'youtube') {
    const about = await fetchChannelAbout(handle);
    return about && {
      links: about.links,
      biography: about.description,
      isPrivate: false,
      capture: (userId) => refreshYouTubeSnapshot(userId, handle),
    };
  }
  const profile = await getSocialHandler(platform)?.fetchProfile(handle);
  return profile
    ? {
        links: profile.links ?? [],
        biography: profile.biography,
        isPrivate: profile.isPrivate,
        // Saved under the name that was proven, or the public page would not
        // recognise the numbers as belonging to it.
        capture: (userId, handleKey) => captureSocialSnapshot(userId, { ...profile, handle: handleKey }),
      }
    : null;
}

/** A few looks for the link in 24 hours. YouTube's page is free to read, so it has more. */
const lookOnce = (net: { key: SocialNetwork }, userId: string) => takeCheck(userId, `prove:${net.key}`, net.key === 'youtube' ? 20 : PROVE_TRIES);
const used = (net: { label: string }) => `You have used your ${net.label} checks for now. Make sure your link is saved there.`;
/** Said with "we couldn't find it", so nobody spends the last one by accident. */
const triesLeft = (left: number | null) =>
  left == null || left >= PROVE_TRIES ? '' : left === 0 ? ' You can check again in 24 hours.' : ` You can check ${left} more ${left === 1 ? 'time' : 'times'} today.`;

// GET: current ownership-claim status for the caller's handle (drives the UI).
export async function GET(req: Request) {
  try {
    const auth = await withAuth(req);
    if (!auth.ok) return auth.res;
    const { supabase, user } = auth;

    const url = new URL(req.url);
    const platform = (url.searchParams.get('platform') || 'instagram').toLowerCase();
    const net = socialNetwork(platform);
    const handle = net && socialHandleKey(net.key, url.searchParams.get('handle'));
    if (!handle) return NextResponse.json({ status: 'none' });

    const { data: claim } = await supabase
      .from('social_account_claims')
      .select('status, verified_at, expires_at')
      .eq('user_id', user.id)
      .eq('platform', platform)
      .eq('handle', handle)
      .maybeSingle();

    // Proven once, but the link has since been taken off (migration 258). 'removed' is
    // still verified and is asked for it; 'paused' has to add it again.
    const link = platform === 'instagram' && claim?.status === 'verified' ? await linkForApp(user.id) : null;
    return NextResponse.json({
      status: link?.state === 'paused' ? 'none' : claim?.status ?? 'none',
      verified_at: claim?.verified_at ?? null,
      link,
    });
  } catch (error: any) {
    return jsonError(500, 'Internal server error', error);
  }
}

export async function POST(req: Request) {
  try {
    const auth = await withAuth(req);
    if (!auth.ok) return auth.res;
    const { supabase, user } = auth;

    // Coarse per-user guard over the per-claim cooldowns below (confirm spends a scrape).
    const limited = await enforceRateLimit(req, { bucket: 'ownership:action', limit: 20, windowMs: 60_000, key: user.id });
    if (limited) return limited;

    const body = await req.json().catch(() => ({}));
    const action = body?.action as string | undefined;
    const platform = (body?.platform as string | undefined)?.toLowerCase() || 'instagram';
    const net = socialNetwork(platform);
    const guide = net && ownershipGuide(net.key);
    if (!net || !guide) return jsonError(400, `Ownership verification for ${platform} is not available yet`);
    if (net.soon) return jsonError(409, `${net.label} is coming soon. You can't verify it yet.`);
    // Case kept for the lookup (a YouTube channel id is case-sensitive)...
    const handle = normalizeSocialHandle(net.key, body?.handle);
    if (!handle) return jsonError(400, 'A handle is required');
    // ...and one lowercase spelling for the claim.
    const normHandle = handle.toLowerCase();

    // The marker is derived from the caller's own username, so it is resolved
    // server-side on every action — a client can never nominate what we look for.
    const username = await ownUsername(supabase, user.id, auth.role as Role);
    if (!username) {
      return jsonError(
        400,
        'Set your Influnet username first — your public profile link is what we look for on your account.',
      );
    }
    const origin = profileOrigin(originFromHeaders(req.headers));
    const marker = profileMarker(origin, username);

    // ── INITIATE ────────────────────────────────────────────────────────────
    if (action === 'initiate') {
      const { data: started, error } = await supabase.rpc('initiate_social_claim', {
        p_platform: platform,
        p_handle: normHandle,
        p_code: marker,
        p_ttl_seconds: TTL_SECONDS,
      });
      if (error) {
        // The DB raises a friendly message when the handle is owned by someone else.
        const already = /already verified/i.test(error.message || '');
        return jsonError(
          already ? 409 : 500,
          already ? `@${normHandle} is already verified on another Influnet account. If that account is yours, log in to it. If not, add your own ${net.label}.` : 'Could not start verification',
          error,
        );
      }
      const alreadyVerified = (started as { status?: string } | null)?.status === 'verified';
      // Mail the marker too. Verification is a two-device job — you start it on
      // the desktop dashboard and finish it in the Instagram app on your phone —
      // so the link needs to exist somewhere reachable from the phone.
      if (!alreadyVerified) try {
        const names = await profileNames([user.id]);
        await deliverEmail({
          userId: user.id,
          templateId: 'verification_code',
          // One mail per claim window per handle. Re-initiating the same handle
          // inside the window is the common "I lost the tab" case and should
          // not produce a second identical mail.
          dedupeKey: `ownership:${platform}:${normHandle}:${user.id}`,
          data: {
            name: nameOf(names, user.id),
            platform: net.label,
            handle: `@${normHandle}`,
            place: guide.place,
            code: marker,
            expiresInMinutes: Math.round(TTL_SECONDS / 60),
            dashboardUrl: '/dashboard/settings#social-accounts',
          },
        });
      } catch (emailErr) {
        console.error('[ownership] verification email failed:', emailErr);
      }

      captureServer('ownership_code_issued', user.id, { network: net.key }, req);

      return NextResponse.json({
        code: marker,
        profile_url: marker,
        // Kept for older clients that read `verify_url`; same value now.
        verify_url: marker,
        display_url: marker.replace(/^https?:\/\//, ''),
        expires_in: TTL_SECONDS,
        already_verified: alreadyVerified,
        // Verified, but the link was taken off since: it has to go back on.
        link_missing: alreadyVerified && net.key === 'instagram' && !!(await linkForApp(user.id)),
        instructions: `${guide.steps.join('. ')}. Then come back and tap Verify. Nothing is posted to your account. Keep the link there: we look for it from time to time.`,
      });
    }

    // ── CONFIRM ─────────────────────────────────────────────────────────────
    if (action === 'confirm') {
      const { data: claim, error: claimErr } = await supabase
        .from('social_account_claims')
        .select('code, status, attempts, last_attempt_at, expires_at')
        .eq('user_id', user.id)
        .eq('platform', platform)
        .eq('handle', normHandle)
        .maybeSingle();
      if (claimErr) return jsonError(500, 'Could not load your verification', claimErr);
      if (claim?.status === 'verified') {
        // Proven, but the link was taken off since: look again before saying yes.
        const missing = net.key === 'instagram' ? await linkForApp(user.id) : null;
        if (!missing) return NextResponse.json({ verified: true, profile_url: marker });
        const look = await lookOnce(net, user.id);
        if (!look.ok) return waitResponse(used(net), look.againAt);
        let profile: Awaited<ReturnType<typeof fetchInstagramProfile>>;
        try {
          profile = await fetchInstagramProfile(handle);
        } catch (err) {
          logger.warn('ownership: link re-check failed', { error: String(err) });
          await look.undo();
          return jsonError(503, `We couldn't check ${net.label} just now. Your link is fine where it is. Please try again in a minute.`);
        }
        if (await linkIsBack(user.id, profile)) return NextResponse.json({ verified: true, profile_url: marker, link_back: true });
        return NextResponse.json({
          verified: false,
          message: profile?.isPrivate
            ? `This ${net.label} account is private, so we can't see your link. Make it public, then try again.`
            : `We couldn't find your Influnet link yet. ${guide.missing}${triesLeft(look.left)}`,
        });
      }
      if (!claim || claim.status !== 'pending' || new Date(claim.expires_at).getTime() < Date.now()) {
        return jsonError(400, 'This verification expired — start it again');
      }
      // Rate-limit BEFORE spending a scrape call.
      if ((claim.attempts ?? 0) >= MAX_ATTEMPTS) {
        return jsonError(429, 'Too many attempts — start verification again in a little while');
      }
      if (claim.last_attempt_at && Date.now() - new Date(claim.last_attempt_at).getTime() < MIN_ATTEMPT_GAP_MS) {
        return jsonError(429, 'Please wait a few seconds before retrying');
      }

      // Each lookup is billed (YouTube's is not), and restarting a claim resets
      // its own attempt counter, so there is a daily ceiling as well.
      const look = await lookOnce(net, user.id);
      if (!look.ok) return waitResponse(used(net), look.againAt);

      // Server-side proof: read the LIVE profile and look for the profile link.
      // Match against the marker we would issue RIGHT NOW, not the one stored on
      // the claim: a creator who renamed themselves mid-flow should verify with
      // their current link, and a stale stored link must never keep working.
      let live: LiveProfile | null;
      try {
        live = await readLive(net.key, handle);
      } catch (err) {
        const kind = err instanceof InstagramProviderError || err instanceof SocialProviderError ? err.kind : 'unknown';
        logger.warn('ownership: live lookup failed', { platform: net.key, kind, error: String(err) });
        // Provider hiccup: it does not use up one of the creator's attempts.
        await look.undo();
        return jsonError(503, `We couldn't check ${net.label} just now. Your link is fine where it is. Please try again in a minute.`);
      }
      if (!live) {
        return jsonError(404, `We couldn't find a public ${net.label} account called ${handle}. Check the name and that the account is public.`);
      }
      const links = live.links;
      // Which places count differs per network; Instagram takes the clickable
      // links field only. See profileProvesUsername.
      const found = profileProvesUsername(net.key, live, username);

      // Record WHICH username's link matched. If a username is ever freed and
      // re-registered, this is what lets an admin tell a genuine claim from a
      // replay against the previous owner's untouched bio.
      const proof = found
        ? {
            scraped_at: new Date().toISOString(),
            proof_source: profileProvesUsername(net.key, { links }, username) ? 'external_url' : 'bio',
            snippet: links.join(' ').slice(0, 280),
            marker,
            username,
          }
        : null;

      const { data: result, error: confErr } = await (privileged(supabase) as typeof supabase).rpc('confirm_social_claim', {
        p_user_id: user.id,
        p_platform: platform,
        p_handle: normHandle,
        p_matched: found,
        p_proof: proof,
      });
      if (confErr) {
        const taken = /already verified/i.test(confErr.message || '');
        return jsonError(
          taken ? 409 : 500,
          taken ? `This ${net.label} account was just verified by another Influnet account.` : 'Could not record verification',
          confErr,
        );
      }

      if (!found) {
        return NextResponse.json({
          verified: false,
          message: live.isPrivate
            ? `This ${net.label} account is private, so we can't see your link. Make it public, then try again.`
            : `We couldn't find your Influnet link yet. ${guide.missing}${triesLeft(look.left)}`,
        });
      }
      if (net.key === 'instagram') after(() => Promise.all([tellLostInstagram(normHandle), tellInviteJoined(normHandle)]));
      // Their numbers were read just now too, so the next update is a day away.
      await takeCheck(user.id, `count:${net.key}`);
      if (auth.role === 'influencer') {
        const keep = live.capture;
        const admin = serviceRoleClient() as any;
        // A link pasted before we cleaned names up is still stored as typed; the
        // public page compares names, so store the proven spelling.
        const { error: nameErr } = await admin
          .from('influencer_profiles').update({ [net.column]: handle }).eq('user_id', user.id);
        if (nameErr) logger.warn('ownership: could not store the proven name', { platform: net.key, error: nameErr.message });
        // Instagram's capture copies pictures, so the creator does not wait for it.
        if (net.key === 'instagram') after(() => keep(user.id, normHandle));
        else await keep(user.id, normHandle);
      }

      // Ownership is a signal in the confidence score, and the checklist the
      // user is staring at renders from the STORED signals of the last check.
      // Without this the item they just satisfied keeps reading "not met"
      // until some later pipeline run lands — and the clients refresh this
      // panel immediately, so in practice it read as broken. Re-scoring here
      // also releases anyone the anti-impersonation gate was holding in
      // review for exactly the reason they have now fixed.
      // Only Instagram feeds the badge score.
      const rescored = net.key === 'instagram'
        ? await rescoreAfterOwnership(supabase, { userId: user.id, role: auth.role as Role })
        : null;

      captureServer('ownership_confirmed', user.id, { network: net.key }, req);

      return NextResponse.json({ verified: true, result, profile_url: marker, verification: rescored });
    }

    return jsonError(400, "Unknown action — use 'initiate' or 'confirm'");
  } catch (error: any) {
    return jsonError(500, 'Internal server error', error);
  }
}
