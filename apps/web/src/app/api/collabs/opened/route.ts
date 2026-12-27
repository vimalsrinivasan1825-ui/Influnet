/**
 * POST /api/collabs/opened { ids } → { ok: true }
 *
 * "I have read these requests." Only the person a request was sent to can mark
 * it, and only they are told: it feeds the Unread figure on their own Home, and
 * is not a read receipt for the brand (migration 226).
 */
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { withAuth, jsonError } from '@/lib/api';
import { enforceRateLimit } from '@/lib/rate-limit';

const OpenedSchema = z.object({ ids: z.array(z.string().uuid()).min(1).max(200) });

export async function POST(req: Request) {
  try {
    const auth = await withAuth(req);
    if (!auth.ok) return auth.res;
    const { supabase, user } = auth;

    const limited = await enforceRateLimit(req, {
      bucket: 'collabs:opened', limit: 60, windowMs: 60_000, key: user.id,
    });
    if (limited) return limited;

    const parsed = OpenedSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return jsonError(400, 'Invalid request ids');

    const { error } = await (supabase.rpc as any)('mark_collab_requests_opened', { p_ids: parsed.data.ids });
    if (error) return jsonError(500, 'Could not mark the requests as opened', error);
    return NextResponse.json({ ok: true });
  } catch (error: any) {
    return jsonError(500, 'Internal server error', error);
  }
}
