import { NextResponse } from 'next/server';
import { enforceRateLimit } from '@/lib/rate-limit';
import { withAuth, jsonError } from '@/lib/api';
import { getInstagramUser } from '@/lib/apify-instagram';
import { captureInstagramSnapshot, captureSocialSnapshot } from '@/lib/social-snapshot';
import { refreshYouTubeSnapshot } from '@/lib/youtube';
import { getSocialHandler, SocialProviderError, type SocialPlatform } from '@/lib/social';
import { getOwnCreatorSocials } from '@/lib/public-profile/get-socials';
import { logger } from '@/lib/logger';
import { takeCheck, waitResponse } from '@/lib/paid-checks';

/**
 * Apify actors run synchronously and can take ~15–50s each. With Facebook and X
 * now refreshing alongside Instagram, the default serverless cap is not enough
 * for a creator who has connected all three.
 */
export const maxDuration = 120;

/**
 * Refresh one Apify-billed platform. Never throws: a provider outage on X must
 * not cost the creator the Instagram refresh they actually came for.
 */
async function refreshPlatform(
  userId: string,
  platform: SocialPlatform,
  handle: string,
): Promise<boolean> {
  const handler = getSocialHandler(platform);
  if (!handler?.supported || !handler.isConfigured()) return false;
  try {
    const profile = await handler.fetchProfile(handle);
    if (!profile) return false;

    // Content, when the platform needs a second call for it (Facebook). Only
    // in-app refreshes pay for this — the signup preview deliberately doesn't,
    // since all it owes the creator is "we can see this account".
    if (handler.fetchPosts && profile.recentPosts.length === 0 && !profile.isPrivate) {
      profile.recentPosts = await handler.fetchPosts(handle);
    }

    // Kept under the proven name; see the ownership route.
    return await captureSocialSnapshot(userId, { ...profile, handle: handle.toLowerCase() });
  } catch (err) {
    logger.warn('profile refresh: platform leg failed (non-fatal)', {
      userId,
      platform,
      error: err instanceof SocialProviderError ? `${err.kind}: ${err.message}` : String(err),
    });
    return false;
  }
}

export async function POST(req: Request) {
  try {
    const auth = await withAuth(req);
    if (!auth.ok) return auth.res;
    const { supabase, user } = auth;

    // 2. Get the creator's connected handles. They live on influencer_profiles
    //    (keyed by user_id), NOT the base profiles table. Checked BEFORE the rate
    //    limiter so a creator with no handle doesn't burn their refresh window.
    const { data: profile, error: profileError } = (await supabase
      .from('influencer_profiles')
      .select('instagram_handle, youtube_handle')
      .eq('user_id', user.id)
      .maybeSingle()) as any;

    if (profileError || !profile) {
      return NextResponse.json({ error: 'No creator profile found' }, { status: 400 });
    }

    const igHandle: string | null = profile.instagram_handle || null;
    // A channel we have captured before stays refreshable even if the profile
    // column is empty: creators reach this route from "Refresh", expecting the
    // numbers on their page to update, and silently skipping the YouTube leg is
    // how a stale subscriber count survives every refresh the creator tries.
    let ytHandle: string | null = profile.youtube_handle || null;
    if (!ytHandle) {
      const { data: captured } = await supabase
        .from('social_snapshots')
        .select('handle')
        .eq('user_id', user.id)
        .eq('platform', 'youtube')
        .maybeSingle();
      ytHandle = (captured as { handle: string | null } | null)?.handle || null;
    }

    // These three are billed and show nowhere until the creator has proven the
    // account is theirs (migration 215), so only proven ones are worth reading.
    const proven = (await getOwnCreatorSocials(user.id)).filter((s) => s.verified);
    const others = proven.filter(
      (s): s is typeof s & { platform: 'facebook' | 'twitter' | 'threads' | 'linkedin' } =>
        s.platform === 'facebook' || s.platform === 'twitter' || s.platform === 'threads' || s.platform === 'linkedin',
    );

    if (!igHandle && !ytHandle && others.length === 0) {
      return NextResponse.json({ error: 'No social handles connected' }, { status: 400 });
    }

    // 3. Each account once every 24 hours (migration 262), whichever button asked.
    //    Checked right before the expensive work, so the early answers above cost
    //    nobody their turn. Accounts already read today are left out, not refused.
    //    A lookup that fails is given back, so failures have a ceiling of their own.
    const limited = await enforceRateLimit(req, { bucket: 'profile:refresh', limit: 4, windowMs: 5 * 60 * 60 * 1000, key: user.id });
    if (limited) return NextResponse.json({ error: 'You have tried this a few times already. Try again in a few hours.' }, { status: 429 });

    let againAt: string | null = null;
    let asked = 0;
    const read = async (platform: string, run: () => Promise<boolean>): Promise<boolean> => {
      const check = await takeCheck(user.id, `count:${platform}`);
      if (!check.ok) {
        if (!againAt || check.againAt < againAt) againAt = check.againAt;
        return false;
      }
      asked += 1;
      const ok = await run().catch((err) => {
        logger.warn('profile refresh: lookup failed', { userId: user.id, platform, error: String(err) });
        return false;
      });
      if (!ok) await check.undo();
      return ok;
    };

    // 4. All at once: independent lookups, and one after another would multiply the
    //    wait. None of them can cost the creator the others.
    const [instagram, youtube, done] = await Promise.all([
      igHandle ? read('instagram', async () => {
        const live = await getInstagramUser(igHandle);
        return live ? captureInstagramSnapshot(user.id, live) : false;
      }) : false,
      ytHandle ? read('youtube', async () => !!(await refreshYouTubeSnapshot(user.id, ytHandle))) : false,
      Promise.all(others.map(async (o) => [o.platform, await read(o.platform, () => refreshPlatform(user.id, o.platform, o.handle))] as const)),
    ]);
    const refreshed = Object.fromEntries(done);

    if (asked === 0 && againAt) return waitResponse('Your numbers were updated less than 24 hours ago.', againAt);
    if (!instagram && !youtube && !done.some(([, ok]) => ok)) {
      return NextResponse.json(
        { error: 'Could not refresh your social data. Check your connected handles and try again.' },
        { status: 502 }
      );
    }

    return NextResponse.json({ success: true, instagram, youtube, facebook: false, twitter: false, threads: false, linkedin: false, ...refreshed });
  } catch (err) {
    return jsonError(500, 'Could not refresh your numbers. Please try again.', err);
  }
}
