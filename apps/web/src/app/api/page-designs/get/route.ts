import { NextResponse } from 'next/server';
import { z } from 'zod';
import { STAR_DESIGN_KEYS } from '@influnet/core/page-designs';
import { jsonError, withAuth } from '@/lib/api';
import { enforceRateLimit } from '@/lib/rate-limit';
import { myDesignPerson } from '@/lib/page-designs/mine';
import { getDesign } from '@/lib/page-designs/server';

/**
 * POST { design, stars } → { ok, paid, left }: gets a design with the creator's stars.
 * `stars` is the price they were shown; a different price now is refused, never charged.
 * Asking again for one they have costs nothing. A refusal is a 409 with a `reason`:
 * off, unavailable, verify_instagram, add_photo, price_changed, not_enough.
 *
 * The designs that go with a topic are not for sale (migration 299).
 *
 * It does not change the page: PUT /api/page-designs/active does.
 */
const Body = z.object({ design: z.enum(STAR_DESIGN_KEYS), stars: z.number().int().min(0).max(100_000) }).strict();

export async function POST(req: Request) {
  try {
    const auth = await withAuth(req, { role: 'influencer' });
    if (!auth.ok) return auth.res;
    const limited = await enforceRateLimit(req, { bucket: 'page-designs:get', limit: 20, windowMs: 60_000, key: auth.user.id });
    if (limited) return limited;
    const parsed = Body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return jsonError(400, 'Choose a design');
    // A page with no photo keeps today's look, so nobody pays before they have one.
    const { data } = await auth.supabase.from('influencer_profiles').select('username').eq('user_id', auth.user.id).maybeSingle();
    const person = await myDesignPerson(auth.user.id, data?.username, new URL(req.url).origin);
    if (person && !person.dp) return NextResponse.json({ error: 'Add a profile photo first', reason: 'add_photo' }, { status: 409 });
    const answer = await getDesign(auth.user.id, parsed.data.design, parsed.data.stars);
    if (answer.ok) return NextResponse.json(answer);
    const short = (answer.stars ?? 0) - (answer.left ?? 0);
    const why = {
      off: 'Page designs are not open yet',
      unavailable: 'This design is coming soon',
      verify_instagram: 'Verify your Instagram first',
      price_changed: `It costs ${answer.stars} stars now. Look again before you get it.`,
      not_enough: `You need ${short} more ${short === 1 ? 'star' : 'stars'}`,
    }[answer.reason];
    return NextResponse.json({ error: why, ...answer }, { status: 409 });
  } catch (error) {
    return jsonError(500, 'Could not get that design', error);
  }
}
