import { NextResponse } from 'next/server';
import { jsonError, withAuth } from '@/lib/api';
import { enforceRateLimit } from '@/lib/rate-limit';
import { refreshLevelUp } from '@/lib/level-up';

/**
 * POST → { enabled, levelUp }: the app was opened. Same answer as GET
 * /api/level-up, and today's star is collected if it has not been (IST day).
 */
export async function POST(req: Request) {
  try {
    const auth = await withAuth(req);
    if (!auth.ok) return auth.res;
    const limited = await enforceRateLimit(req, { bucket: 'level-up:check-in', limit: 30, windowMs: 60_000, key: auth.user.id });
    if (limited) return limited;
    const levelUp = auth.role === 'influencer' ? await refreshLevelUp(auth.user.id, true) : null;
    return NextResponse.json({ enabled: levelUp !== null, levelUp });
  } catch (error) {
    return jsonError(500, 'Could not load your level', error);
  }
}
