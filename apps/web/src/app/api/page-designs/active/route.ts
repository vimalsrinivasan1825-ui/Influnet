import { NextResponse } from 'next/server';
import { z } from 'zod';
import { DESIGN_KEYS } from '@influnet/core/page-designs';
import { jsonError, withAuth } from '@/lib/api';
import { enforceRateLimit } from '@/lib/rate-limit';
import { myDesignPerson } from '@/lib/page-designs/mine';
import { putDesignOnPage } from '@/lib/page-designs/server';

/**
 * PUT { design } → { ok, active }: puts a design on the creator's public page,
 * or takes it off with `null`. A refusal is a 409 with a `reason` the app can
 * act on: off, unavailable, verify_instagram, not_owned, add_photo,
 * and for a design that goes with a topic: finish_profile, not_your_topic.
 */
const Body = z.object({ design: z.enum(DESIGN_KEYS).nullable() }).strict();

const WHY = {
  off: 'Page designs are not open yet',
  unavailable: 'This design is coming soon',
  verify_instagram: 'Verify your Instagram first',
  not_owned: 'You do not have this design yet',
  finish_profile: 'Fill in the rest of your profile first',
  not_your_topic: 'This design goes with a topic that is not on your profile',
  add_photo: 'Add a profile photo first',
} as const;

const refuse = (reason: keyof typeof WHY) => NextResponse.json({ error: WHY[reason], reason }, { status: 409 });

export async function PUT(req: Request) {
  try {
    const auth = await withAuth(req, { role: 'influencer' });
    if (!auth.ok) return auth.res;
    const limited = await enforceRateLimit(req, { bucket: 'page-designs:use', limit: 20, windowMs: 60_000, key: auth.user.id });
    if (limited) return limited;
    const parsed = Body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return jsonError(400, 'Choose a design');
    const { design } = parsed.data;

    // Without a photo the page stays as it is, so say so instead of "done".
    if (design) {
      const { data } = await auth.supabase.from('influencer_profiles').select('username').eq('user_id', auth.user.id).maybeSingle();
      const person = await myDesignPerson(auth.user.id, data?.username, new URL(req.url).origin);
      if (person && !person.dp) return refuse('add_photo');
    }

    const result = await putDesignOnPage(auth.user.id, design);
    return result.ok ? NextResponse.json(result) : refuse(result.reason);
  } catch (error) {
    return jsonError(500, 'Could not change your page', error);
  }
}
