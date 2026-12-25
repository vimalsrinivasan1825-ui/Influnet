import { NextResponse } from 'next/server';
import { jsonError, withAuth } from '@/lib/api';
import { refreshLevelUp } from '@/lib/level-up';

/**
 * GET → { enabled, levelUp }: the signed-in creator's level, stars and badges.
 *
 * Reading also pays any star that has come due since the last read (a brand
 * rated them, an account was verified). It is worked out from what is already
 * in the database, so asking twice pays nothing twice.
 */
export async function GET(req: Request) {
  try {
    const auth = await withAuth(req);
    if (!auth.ok) return auth.res;
    const levelUp = auth.role === 'influencer' ? await refreshLevelUp(auth.user.id) : null;
    return NextResponse.json({ enabled: levelUp !== null, levelUp });
  } catch (error) {
    return jsonError(500, 'Could not load your level', error);
  }
}
