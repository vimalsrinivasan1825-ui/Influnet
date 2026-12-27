/**
 * "Someone opened this creator's profile." Sent by the public page each
 * time it loads; see lib/profile-visits.ts for how views are counted.
 *
 * A signed-in visitor is also recorded by name, for the creator's "Who viewed
 * your profile". This is the only place the website does that: recording it while
 * rendering too would count each open twice.
 *
 * Always answers 204, like link-click: an unknown username, a bot, a duplicate
 * and a recorded visit look the same from outside.
 */
import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { enforceRateLimit } from '@/lib/rate-limit';
import { createRSCClient } from '@/lib/supabase/server-rsc';
import { captureException } from '@/lib/observability';
import { crossesTestBoundary } from '@/lib/test-accounts';
import { isBotUserAgent, isVisitorId, recordProfileVisit, visitDevice, visitSource } from '@/lib/profile-visits';
import { logger } from '@/lib/logger';

const noContent = () => new NextResponse(null, { status: 204 });

/** The signed-in visitor from the session cookie (a beacon sends no header). */
async function viewerFromCookies() {
  try {
    const rsc = await createRSCClient();
    const { data } = await rsc.auth.getUser();
    return data.user ? { id: data.user.id, rsc } : null;
  } catch {
    return null;
  }
}

export async function POST(
  req: Request,
  { params }: { params: Promise<{ username: string }> },
) {
  // Generous, because everyone reaching profiles through influnet.io shares
  // the marketing site's address. The per-profile daily ceiling in
  // record_profile_visit() is what bounds the table.
  const limited = await enforceRateLimit(req, {
    bucket: 'profile:visit',
    limit: 3000,
    windowMs: 60_000,
  });
  if (limited) return limited;

  const ua = req.headers.get('user-agent');
  if (isBotUserAgent(ua)) return noContent();

  try {
    const body = (await req.json().catch(() => null)) as { visitor?: unknown; ref?: unknown } | null;
    const visitorId = isVisitorId(body?.visitor) ? body!.visitor as string : null;
    const viewer = await viewerFromCookies();
    if (!viewer && !visitorId) return noContent();

    const { username } = await params;
    if (!/^[A-Za-z0-9_]{3,30}$/.test(username)) return noContent();

    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) return noContent();
    const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

    const { data: creator } = await admin
      .from('influencer_profiles')
      .select('user_id')
      .eq('username', username.toLowerCase())
      .maybeSingle();
    if (!creator?.user_id) return noContent();

    // Every open counts, but these two never get a name: the creator opening their
    // own shared link, and a test account on a real profile (migration 212).
    const named =
      viewer && viewer.id !== creator.user_id && !(await crossesTestBoundary(viewer.id, creator.user_id))
        ? viewer
        : null;
    if (named) {
      const { error } = await (named.rsc.rpc as any)('record_profile_view', { p_influencer_user_id: creator.user_id });
      if (error) captureException(error, { tags: { route: 'creators/[username]/visit', step: 'record_profile_view' } });
    }

    await recordProfileVisit({
      profileUserId: creator.user_id,
      viewerUserId: named?.id ?? null,
      visitorId,
      source: visitSource(ua, body?.ref),
      device: visitDevice(ua),
    });
  } catch (error) {
    logger.warn('profile-visit: not recorded (non-fatal)', {
      error: error instanceof Error ? error.message : String(error),
    });
  }
  return noContent();
}
