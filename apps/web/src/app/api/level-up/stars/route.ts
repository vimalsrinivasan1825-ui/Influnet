import { NextResponse } from 'next/server';
import { jsonError, withAuth } from '@/lib/api';
import { serviceRoleClient } from '@/lib/supabase/service';

const PAGE = 30;

/**
 * GET ?offset= → { stars, total }: every star the signed-in creator earned, the
 * newest first, each with its reason. One the team took back is still listed,
 * marked `revoked_at`: a total that quietly drops looks like a bug.
 */
export async function GET(req: Request) {
  try {
    const auth = await withAuth(req);
    if (!auth.ok) return auth.res;
    if (auth.role !== 'influencer') return jsonError(403, 'Only creators have stars');
    const admin = serviceRoleClient() as any;
    if (!admin) return jsonError(503, 'Not available right now');
    const raw = Number(new URL(req.url).searchParams.get('offset') ?? 0);
    const offset = Number.isInteger(raw) && raw > 0 ? raw : 0;

    const { data: settings } = await admin.from('level_up_settings').select('enabled').maybeSingle();
    if (!settings?.enabled) return NextResponse.json({ stars: [], total: 0 });
    const { data, count, error } = await admin
      .from('creator_stars')
      .select('id, action, points, detail, earned_at, revoked_at', { count: 'exact' })
      .eq('user_id', auth.user.id)
      .order('earned_at', { ascending: false })
      .order('id', { ascending: false })
      .range(offset, offset + PAGE - 1);
    if (error) return jsonError(500, 'Could not load your stars', error);
    return NextResponse.json({ stars: data ?? [], total: count ?? 0 });
  } catch (error) {
    return jsonError(500, 'Could not load your stars', error);
  }
}
