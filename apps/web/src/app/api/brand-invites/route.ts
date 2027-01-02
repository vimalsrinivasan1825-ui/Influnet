import { NextResponse } from 'next/server';
import { z } from 'zod';
import { jsonError, withAuth } from '@/lib/api';
import { businessTurnedDown, inviteCreator, listInvites } from '@/lib/brand-invites';
import { findCreatorIds } from '@/lib/creator-lookup';
import { enforceRateLimit } from '@/lib/rate-limit';
import { resolveLookup } from '@/lib/search-query';
import { originFromHeaders } from '@/lib/site';
import { serviceRoleClient } from '@/lib/supabase/service';
import { hiddenFromViewer } from '@/lib/test-accounts';

/**
 * Creators a business invited who were not on Influnet yet (migration 303).
 *
 * GET → { invites, stars }: newest joined first, at most 50.
 * POST { q } → { invite }: `q` is an Instagram name or link. The same name again answers
 *       the same link. 409 when that creator is already here.
 *
 * A business waiting to be verified may invite, as it may send requests.
 */
const Body = z.object({ q: z.string().trim().min(1).max(100) });
const DAY = 24 * 60 * 60 * 1000;
const noStore = { headers: { 'Cache-Control': 'private, no-store' } };

export async function GET(req: Request) {
  try {
    const auth = await withAuth(req);
    if (!auth.ok) return auth.res;
    if (auth.role !== 'business_owner') return jsonError(403, 'This is for business accounts.');
    return NextResponse.json(await listInvites(auth.user.id, originFromHeaders(req.headers)), noStore);
  } catch (error) {
    return jsonError(500, 'Could not load your invites', error);
  }
}

export async function POST(req: Request) {
  try {
    const auth = await withAuth(req);
    if (!auth.ok) return auth.res;
    if (auth.role !== 'business_owner') return jsonError(403, 'This is for business accounts.');
    const me = auth.user.id;
    const limited = await enforceRateLimit(req, { bucket: 'brand-invites', limit: 30, windowMs: DAY, key: me });
    if (limited) return limited;
    const parsed = Body.safeParse(await req.json().catch(() => null));
    const handle = parsed.success ? resolveLookup(parsed.data.q)?.instagram : null;
    if (!handle) return jsonError(400, 'Type their Instagram name to invite them.');
    if (await businessTurnedDown(me)) return jsonError(403, 'We could not verify your business, so you cannot invite creators yet.');

    const admin = serviceRoleClient();
    if (!admin) return jsonError(500, 'Could not make the invite', new Error('service role key missing'));
    const here = (await findCreatorIds(admin, { username: null, instagram: handle })).map((m) => m.userId);
    const hidden = await hiddenFromViewer(me, here);
    if (here.some((one) => !hidden.has(one))) return jsonError(409, 'This creator is already on Influnet. Search them and send a request.');

    return NextResponse.json({ invite: await inviteCreator(me, handle, originFromHeaders(req.headers)) }, noStore);
  } catch (error) {
    return jsonError(500, 'Could not make the invite', error);
  }
}
