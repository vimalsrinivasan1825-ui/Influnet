import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  normalizeSocialHandle,
  socialNetwork,
  totalFollowers,
  type CreatorSocial,
  type SocialNetwork,
} from '@influnet/core';
import { withAuth, jsonError } from '@/lib/api';
import { captureServer } from '@/lib/analytics-server';
import { enforceRateLimit } from '@/lib/rate-limit';
import { serviceRoleClient } from '@/lib/supabase/service';
import { getSocialHandler } from '@/lib/social';
import { captureInstagramSnapshot, captureSocialSnapshot } from '@/lib/social-snapshot';
import { refreshYouTubeSnapshot } from '@/lib/youtube';
import { fetchInstagramProfile } from '@/lib/instagram';
import { linkForApp } from '@/lib/instagram-link';
import { logger } from '@/lib/logger';
import { nextChecks, takeCheck, waitResponse } from '@/lib/paid-checks';

/**
 * A creator's social accounts and their audience counts (migration 209).
 *
 * Saving an account here does NOT make it public. It is listed to its owner with
 * `verified: false` until they prove it is theirs through
 * /api/verification/ownership (migration 215); brands see proven ones only.
 *
 * GET                                  → { socials, total, link_missing, next_count_at }
 *   `link_missing`: their Influnet link was taken off Instagram (migration 258).
 *   `next_count_at`: { instagram: when its count can be read again }, once every 24 hours.
 * PUT    { platform, handle, followers? } → add or change one; same envelope
 * POST   { platform }                  → read the count from the network now;
 *                                        same envelope plus { counted: boolean }
 * DELETE { platform }                  → remove one
 *
 * `followers` is the creator's own number. It is stored apart from the counts
 * we read ourselves and is only used where we have none.
 *
 * Writes go through the service role: `authenticated` may not write counts at
 * all, and clearing a stale count has to happen with the handle change.
 */
export const maxDuration = 60;

const Platform = z.string().refine((p) => !!socialNetwork(p), 'Unknown network');
const PutSchema = z.object({
  platform: Platform,
  handle: z.string().min(1).max(300),
  followers: z.number().int().min(0).max(2_000_000_000).nullable().optional(),
});
const OneSchema = z.object({ platform: Platform });

async function creatorAuth(req: Request) {
  const auth = await withAuth(req);
  if (!auth.ok) return auth;
  if (auth.role !== 'influencer') {
    return { ok: false as const, res: jsonError(403, 'Social accounts belong to creator profiles') };
  }
  const admin = serviceRoleClient();
  if (!admin) return { ok: false as const, res: jsonError(500, 'Server misconfigured: missing service role key') };
  return { ...auth, admin: admin as any };
}

async function answer(admin: any, userId: string, extra: Record<string, unknown> = {}) {
  const { data, error } = await admin.rpc('get_own_creator_socials', { p_user_id: userId });
  if (error) return jsonError(500, 'Could not load your social accounts', error);
  const socials = ((data ?? []) as CreatorSocial[]).filter((s) => socialNetwork(s.platform));
  // The total is what brands see, so it counts proven accounts only.
  const [link, next] = await Promise.all([linkForApp(userId).catch(() => null), nextChecks(userId)]);
  const next_count_at = Object.fromEntries(socials.flatMap((s) => (next[`count:${s.platform}`] ? [[s.platform, next[`count:${s.platform}`]]] : [])));
  return NextResponse.json({ socials, total: totalFollowers(socials.filter((s) => s.verified)), link_missing: !!link, next_count_at, ...extra });
}

export async function GET(req: Request) {
  try {
    const auth = await creatorAuth(req);
    if (!auth.ok) return auth.res;
    return await answer(auth.admin, auth.user.id);
  } catch (error) {
    return jsonError(500, 'Internal server error', error);
  }
}

export async function PUT(req: Request) {
  try {
    const auth = await creatorAuth(req);
    if (!auth.ok) return auth.res;
    const { admin, user } = auth;
    const limited = await enforceRateLimit(req, { bucket: 'profile:socials', limit: 30, windowMs: 60_000, key: user.id });
    if (limited) return limited;

    const parsed = PutSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return jsonError(400, parsed.error.issues[0]?.message ?? 'Validation failed');
    const net = socialNetwork(parsed.data.platform)!;
    const handle = normalizeSocialHandle(net.key, parsed.data.handle);
    if (!handle) return jsonError(400, `That doesn't look like a ${net.label} name or link`);

    const { data: row, error: readErr } = await admin
      .from('influencer_profiles').select(net.column).eq('user_id', user.id).maybeSingle();
    if (readErr) return jsonError(500, 'Could not load your profile', readErr);
    if (!row) return jsonError(404, 'No creator profile found');

    const before = normalizeSocialHandle(net.key, row[net.column]);
    const changed = before?.toLowerCase() !== handle.toLowerCase();
    if (changed && net.soon) return jsonError(409, `${net.label} is coming soon. You can't add it yet.`);
    // Typing a name takes nothing, but one its owner has proven is not on offer.
    if (changed) {
      const { data: owner } = await admin
        .from('social_account_claims').select('user_id')
        .eq('platform', net.key).eq('handle', handle.toLowerCase()).eq('status', 'verified').neq('user_id', user.id)
        .maybeSingle();
      if (owner) return jsonError(409, `@${handle} is already verified on another Influnet account. If that account is yours, log in to it. If not, add your own ${net.label}.`);
    }
    const updates: Record<string, unknown> = { [net.column]: handle, updated_at: new Date().toISOString() };
    // A different account's audience must not carry over to this one.
    if (changed && net.countColumn) updates[net.countColumn] = 0;
    const { error } = await admin.from('influencer_profiles').update(updates).eq('user_id', user.id);
    if (error) return jsonError(500, 'Could not save that account', error);

    if (changed && before) {
      // The old account's captured posts and numbers leave the public page too.
      await admin.from('social_snapshots').delete().eq('user_id', user.id).eq('platform', net.key);
      // Let go of the old account, so whoever holds it now can prove it.
      await admin.from('social_account_claims').delete().eq('user_id', user.id).eq('platform', net.key).neq('handle', handle.toLowerCase());
    }

    if (parsed.data.followers != null) {
      const { error: countErr } = await admin.from('creator_social_counts').upsert({
        user_id: user.id, platform: net.key, handle, followers: parsed.data.followers,
        updated_at: new Date().toISOString(),
      }, { onConflict: 'user_id,platform' });
      if (countErr) return jsonError(500, 'Saved the account, but not the count. Please try again.', countErr);
    } else if (changed || parsed.data.followers === null) {
      await admin.from('creator_social_counts').delete().eq('user_id', user.id).eq('platform', net.key);
    }

    if (changed) captureServer('social_handle_added', user.id, { platform: net.key }, req);
    return await answer(admin, user.id);
  } catch (error) {
    return jsonError(500, 'Internal server error', error);
  }
}

/** Read one network's count now. False when the network could not be read. */
async function measure(userId: string, platform: SocialNetwork, handle: string): Promise<boolean> {
  try {
    if (platform === 'youtube') return !!(await refreshYouTubeSnapshot(userId, handle));
    const handler = getSocialHandler(platform);
    if (!handler?.supported || !handler.isConfigured()) return false;
    if (platform === 'instagram') {
      const ig = await fetchInstagramProfile(handle);
      return ig ? await captureInstagramSnapshot(userId, ig) : false;
    }
    const profile = await handler.fetchProfile(handle);
    // Facebook sends posts from a second call. Without it this refresh would
    // replace the posts we hold with none.
    if (profile && handler.fetchPosts && profile.recentPosts.length === 0 && !profile.isPrivate) {
      profile.recentPosts = await handler.fetchPosts(handle);
    }
    return profile && profile.followerCount != null ? await captureSocialSnapshot(userId, { ...profile, handle: handle.toLowerCase() }) : false;
  } catch (err) {
    logger.warn('socials: count lookup failed', { userId, platform, error: String(err) });
    return false;
  }
}

export async function POST(req: Request) {
  try {
    const auth = await creatorAuth(req);
    if (!auth.ok) return auth.res;
    const { admin, user } = auth;
    const parsed = OneSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return jsonError(400, parsed.error.issues[0]?.message ?? 'Validation failed');
    const net = socialNetwork(parsed.data.platform)!;
    if (!net.counted) return jsonError(400, `${net.label} does not publish a count we can read. Add yours by hand.`);

    const { data: row } = await admin
      .from('influencer_profiles').select(net.column).eq('user_id', user.id).maybeSingle();
    const handle = normalizeSocialHandle(net.key, row?.[net.column]);
    if (!handle) return jsonError(400, `Add your ${net.label} account first`);

    const { data: claim } = await admin
      .from('social_account_claims').select('id')
      .eq('user_id', user.id).eq('platform', net.key).eq('handle', handle.toLowerCase()).eq('status', 'verified')
      .maybeSingle();
    if (!claim) return jsonError(409, `Verify that this ${net.label} account is yours first. We read the count as part of that.`);

    // A lookup that fails is given back, so failures have a ceiling of their own.
    const limited = await enforceRateLimit(req, {
      bucket: `profile:socials:count:${net.key}`, limit: 4, windowMs: 5 * 60 * 60_000, key: user.id,
    });
    if (limited) return jsonError(429, `You've tried ${net.label} a few times already. Try again in a few hours.`);
    const check = await takeCheck(user.id, `count:${net.key}`);
    if (!check.ok) return waitResponse(`${net.label} was updated less than 24 hours ago.`, check.againAt);

    const counted = await measure(user.id, net.key, handle);
    if (!counted) await check.undo();
    return await answer(admin, user.id, { counted });
  } catch (error) {
    return jsonError(500, 'Internal server error', error);
  }
}

export async function DELETE(req: Request) {
  try {
    const auth = await creatorAuth(req);
    if (!auth.ok) return auth.res;
    const { admin, user } = auth;
    const parsed = OneSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return jsonError(400, parsed.error.issues[0]?.message ?? 'Validation failed');
    const net = socialNetwork(parsed.data.platform)!;

    const updates: Record<string, unknown> = { [net.column]: null, updated_at: new Date().toISOString() };
    if (net.countColumn) updates[net.countColumn] = 0;
    const { error } = await admin.from('influencer_profiles').update(updates).eq('user_id', user.id);
    if (error) return jsonError(500, 'Could not remove that account', error);
    await admin.from('creator_social_counts').delete().eq('user_id', user.id).eq('platform', net.key);
    // The captured numbers go with it, or the public page keeps showing them.
    await admin.from('social_snapshots').delete().eq('user_id', user.id).eq('platform', net.key);
    // The proof too: an account nobody lists is free for its owner to claim.
    await admin.from('social_account_claims').delete().eq('user_id', user.id).eq('platform', net.key);
    return await answer(admin, user.id);
  } catch (error) {
    return jsonError(500, 'Internal server error', error);
  }
}
