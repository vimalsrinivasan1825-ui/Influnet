import { NextResponse } from 'next/server';
import { jsonError, withAuth } from '@/lib/api';
import { enforceRateLimit } from '@/lib/rate-limit';
import { myDesignPerson } from '@/lib/page-designs/mine';
import { designState } from '@/lib/page-designs/server';

/**
 * GET → { enabled, instagram_verified, profile_done, active, designs, stars }: the page designs
 * as this creator sees them. `{ enabled: false }` alone when they are not open to
 * them. A design with a `niche` goes with that topic: it is theirs once Instagram is
 * verified and `profile_done`. `?preview=1` adds { photo, person }, their own data to draw previews with.
 */
export async function GET(req: Request) {
  try {
    const auth = await withAuth(req);
    if (!auth.ok) return auth.res;
    if (auth.role !== 'influencer') return NextResponse.json({ enabled: false });
    const limited = await enforceRateLimit(req, { bucket: 'page-designs:read', limit: 30, windowMs: 60_000, key: auth.user.id });
    if (limited) return limited;

    const state = await designState(auth.user.id);
    if (!state?.enabled) return NextResponse.json({ enabled: false });
    if (new URL(req.url).searchParams.get('preview') !== '1') return NextResponse.json(state);
    const { data } = await auth.supabase.from('influencer_profiles').select('username').eq('user_id', auth.user.id).maybeSingle();
    const person = await myDesignPerson(auth.user.id, data?.username, new URL(req.url).origin);
    return NextResponse.json({ ...state, photo: !!person?.dp, person });
  } catch (error) {
    return jsonError(500, 'Could not load page designs', error);
  }
}
