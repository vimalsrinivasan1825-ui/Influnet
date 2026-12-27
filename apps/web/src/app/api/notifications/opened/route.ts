import { NextResponse } from 'next/server';
import { z } from 'zod';
import { jsonError, withAuth } from '@/lib/api';
import { serviceRoleClient } from '@/lib/service-client';

/**
 * POST /api/notifications/opened { deliveryId } | { nudgeId } → { ok }
 *
 * Called when someone taps a push: a broadcast (deliveryId) or a reminder
 * (nudgeId). Only a row that belongs to the caller is ever marked, so a guessed
 * id does nothing.
 */
const id = z.number().int().positive();
const Schema = z.union([z.object({ deliveryId: id }), z.object({ nudgeId: id })]);

export async function POST(req: Request) {
  try {
    const auth = await withAuth(req);
    if (!auth.ok) return auth.res;
    const parsed = Schema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) return NextResponse.json({ ok: false }, { status: 400 });
    if ('nudgeId' in parsed.data) {
      const admin = serviceRoleClient() as any;
      if (!admin) return NextResponse.json({ ok: false });
      const { error } = await admin.from('nudge_log').update({ opened_at: new Date().toISOString() })
        .eq('id', parsed.data.nudgeId).eq('user_id', auth.user.id).is('opened_at', null);
      return NextResponse.json({ ok: !error });
    }
    const { error } = await auth.supabase.rpc('mark_delivery_opened', { p_delivery_id: parsed.data.deliveryId });
    if (error) return NextResponse.json({ ok: false });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return jsonError(500, 'Could not record that', error);
  }
}
