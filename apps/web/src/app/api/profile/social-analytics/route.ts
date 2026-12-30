import { after, NextResponse } from 'next/server';
import { linkedAudience } from '@influnet/core';
import { withAuth, jsonError } from '@/lib/api';
import { enforceRateLimit } from '@/lib/rate-limit';
import { serviceRoleClient } from '@/lib/supabase/service';
import { getOwnCreatorSocials } from '@/lib/public-profile/get-socials';
import { buildSocialAnalytics, type HistoryRow, type SnapshotRow } from '@/lib/social-analytics';
import { socialCachePublicUrl } from '@/lib/social-snapshot';
import { refreshYouTubeSnapshot } from '@/lib/youtube';
import { nextChecks } from '@/lib/paid-checks';

/** YouTube is free to read, so its numbers are kept this fresh without asking. */
const YOUTUBE_STALE_MS = 12 * 60 * 60_000;

/**
 * All of a creator's social accounts in one place: GET → { accounts, total_followers }.
 * An account's `next_update_at` is when its numbers can be read again, null when they can now.
 *
 * Reads what was captured earlier. Fresh numbers for one network come from
 * POST /api/profile/socials { platform }, which is the billed, rate-limited path.
 */
export async function GET(req: Request) {
  try {
    const auth = await withAuth(req);
    if (!auth.ok) return auth.res;
    const { user, role } = auth;
    if (role !== 'influencer') return jsonError(403, 'Social accounts belong to creator profiles');
    const limited = await enforceRateLimit(req, { bucket: 'profile:social-analytics', limit: 30, windowMs: 60_000, key: user.id });
    if (limited) return limited;

    // Service role: the history table is closed to clients. Only this user's rows are asked for.
    const admin = serviceRoleClient() as any;
    if (!admin) return jsonError(500, 'Server misconfigured: missing service role key');
    const since = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);
    const [linked, snaps, history, signup, next] = await Promise.all([
      getOwnCreatorSocials(user.id),
      admin.from('social_snapshots')
        .select('platform, handle, posts_count, avg_views, engagement_rate, recent_posts, fetched_at')
        .eq('user_id', user.id),
      admin.from('social_stats_daily').select('platform, handle, day, follower_count').eq('user_id', user.id).gte('day', since),
      admin.from('influencer_profiles')
        .select('instagram_handle, instagram_followers, youtube_handle, youtube_subscribers')
        .eq('user_id', user.id).maybeSingle(),
      nextChecks(user.id),
    ]);
    if (snaps.error) return jsonError(500, 'Could not load your social numbers', snaps.error);

    // Until a network has been read, the count from sign-up stands in, as it does on Home.
    const first = signup.data;
    const atSignup: Record<string, number | null | undefined> = {
      instagram: first?.instagram_handle ? first.instagram_followers : null,
      youtube: first?.youtube_handle ? first.youtube_subscribers : null,
    };
    const socials = linked.map((s) => ({ ...s, followers: s.followers ?? atSignup[s.platform] ?? null }));

    const accounts = buildSocialAnalytics(
      socials,
      snaps.data as SnapshotRow[],
      // Growth is an extra: without it the rest of the page still stands.
      (history.data ?? []) as HistoryRow[],
      socialCachePublicUrl,
    );

    const youtube = accounts.find((a) => a.platform === 'youtube' && a.verified);
    if (youtube && Date.now() - (Date.parse(youtube.fetched_at ?? '') || 0) > YOUTUBE_STALE_MS) {
      after(() => refreshYouTubeSnapshot(user.id, youtube.handle).then(() => undefined));
    }

    return NextResponse.json({ accounts: accounts.map((a) => ({ ...a, next_update_at: next[`count:${a.platform}`] ?? null })), total_followers: linkedAudience(socials) });
  } catch (error) {
    return jsonError(500, 'Internal server error', error);
  }
}
