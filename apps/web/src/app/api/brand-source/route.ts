import { NextResponse } from 'next/server';
import { z } from 'zod';
import { jsonError, withAuth } from '@/lib/api';
import { firstVisible, notReadyYet, readBrandSource, saveBrandSource } from '@/lib/brand-source';
import { findCreatorIds } from '@/lib/creator-lookup';
import { enforceRateLimit } from '@/lib/rate-limit';
import { resolveLookup } from '@/lib/search-query';
import { serviceRoleClient } from '@/lib/supabase/service';

/**
 * How a business came to Influnet, and the creator who brought it (migration 306).
 *
 * GET → { source, creator, sent }.
 * POST { source, via, creator?, creator_id? } → the same. `creator` is what was typed or
 *      what the link said: a username, an Instagram name or a link to either. When it
 *      names nobody, nothing is saved and `creator` is null, with `invite` when that
 *      Instagram name can be invited, or `not_ready` when they have not verified Instagram yet.
 */
const Body = z.object({
  source: z.enum(['creator', 'ad', 'friend', 'search', 'other']),
  via: z.enum(['link', 'install', 'website', 'asked']).default('asked'),
  creator: z.string().trim().min(1).max(100).optional(),
  creator_id: z.string().uuid().optional(),
});
const noStore = { headers: { 'Cache-Control': 'private, no-store' } };

export async function GET(req: Request) {
  try {
    const auth = await withAuth(req);
    if (!auth.ok) return auth.res;
    if (auth.role !== 'business_owner') return jsonError(403, 'This is for business accounts.');
    return NextResponse.json(await readBrandSource(auth.user.id), noStore);
  } catch (error) {
    return jsonError(500, 'Could not load this', error);
  }
}

export async function POST(req: Request) {
  try {
    const auth = await withAuth(req);
    if (!auth.ok) return auth.res;
    if (auth.role !== 'business_owner') return jsonError(403, 'This is for business accounts.');
    const me = auth.user.id;
    // An exact lookup, so it is throttled as the search is.
    const limited = await enforceRateLimit(req, { bucket: 'brand-source', limit: 30, windowMs: 60_000, key: me });
    if (limited) return limited;
    const parsed = Body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return jsonError(400, 'Please pick an answer.');
    const { source, via, creator, creator_id } = parsed.data;

    if (source !== 'creator') {
      await saveBrandSource(me, source, via, null);
      return NextResponse.json(await readBrandSource(me), noStore);
    }

    const want = creator ? resolveLookup(creator) : null;
    let ids: string[] = [];
    if (creator_id) {
      ids = [creator_id];
    } else if (want) {
      const admin = serviceRoleClient();
      if (!admin) return jsonError(500, 'Could not look that up', new Error('service role key missing'));
      ids = (await findCreatorIds(admin, want)).map((m) => m.userId);
    }
    const found = await firstVisible(me, ids);
    if (!found) {
      return NextResponse.json({
        source: null, creator: null, sent: false,
        invite: !ids.length && want?.instagram ? { handle: want.instagram } : null,
        not_ready: !!creator && !creator_id && (await notReadyYet(me, ids)),
      }, noStore);
    }
    await saveBrandSource(me, 'creator', via, found);
    return NextResponse.json(await readBrandSource(me), noStore);
  } catch (error) {
    return jsonError(500, 'Could not save this', error);
  }
}
