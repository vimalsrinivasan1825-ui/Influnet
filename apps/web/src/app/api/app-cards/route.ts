import { NextResponse } from 'next/server';
import { z } from 'zod';
import { jsonError, withAuth } from '@/lib/api';
import { enforceRateLimit } from '@/lib/rate-limit';
import { creatorSetup, markAppCard, nextAppCard } from '@/lib/creator-setup';

/**
 * GET  → { card, setup }
 *   `card`: the one card to show at this opening, or null. Null whenever a
 *   broadcast is waiting, one was shown too recently, or today's are used up.
 *   `setup`: what a creator still has to fill in and whether they are locked;
 *   null for a brand.
 * POST { card, action: shown|tapped } → { ok }
 *
 * Reading changes nothing. A card counts once the app says it is on the screen.
 */
const Mark = z.object({ card: z.string().uuid(), action: z.enum(['shown', 'tapped']) });

export async function GET(req: Request) {
  try {
    const auth = await withAuth(req);
    if (!auth.ok) return auth.res;
    const [card, setup] = await Promise.all([
      nextAppCard(auth.user.id),
      auth.role === 'influencer' ? creatorSetup(auth.user.id) : null,
    ]);
    return NextResponse.json({ card, setup });
  } catch (error) {
    return jsonError(500, 'Could not load that', error);
  }
}

export async function POST(req: Request) {
  try {
    const auth = await withAuth(req);
    if (!auth.ok) return auth.res;
    const limited = await enforceRateLimit(req, { bucket: 'app-cards', limit: 60, windowMs: 60_000, key: auth.user.id });
    if (limited) return limited;
    const parsed = Mark.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return jsonError(400, 'Validation failed');
    await markAppCard(auth.user.id, parsed.data.card, parsed.data.action);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return jsonError(500, 'Could not record that', error);
  }
}
