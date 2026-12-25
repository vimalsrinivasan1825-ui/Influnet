import { NextResponse } from 'next/server';
import { z } from 'zod';
import { BADGE_KEYS } from '@influnet/core';
import { jsonError, withAuth } from '@/lib/api';
import { serviceRoleClient } from '@/lib/supabase/service';

const SeenSchema = z
  .object({ level: z.number().int().min(1).max(10).optional(), badges: z.array(z.enum(BADGE_KEYS)).max(BADGE_KEYS.length).optional() })
  .strict()
  .refine((v) => v.level !== undefined || !!v.badges?.length, 'Nothing to mark');

/** POST { level?, badges? } → { ok }: these celebrations were watched, on any device. */
export async function POST(req: Request) {
  try {
    const auth = await withAuth(req);
    if (!auth.ok) return auth.res;
    if (auth.role !== 'influencer') return jsonError(403, 'Only creators have a level');
    const parsed = SeenSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return jsonError(400, parsed.error.issues[0]?.message ?? 'Validation failed');
    const admin = serviceRoleClient() as any;
    if (!admin) return jsonError(503, 'Not available right now');
    const { error } = await admin.rpc('level_up_seen', {
      p_user: auth.user.id, p_level: parsed.data.level ?? null, p_badges: parsed.data.badges ?? null,
    });
    if (error) return jsonError(500, 'Could not save that', error);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return jsonError(500, 'Could not save that', error);
  }
}
