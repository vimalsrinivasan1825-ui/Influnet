import { NextResponse } from 'next/server';
import { z } from 'zod';
import { jsonError, platformFromUserAgent, withAuth } from '@/lib/api';
import { enforceRateLimit } from '@/lib/rate-limit';
import { serviceRoleClient } from '@/lib/service-client';

/**
 * POST /api/notifications/answer { place, answer, platform?, appVersion? } → { ok }
 *
 * What the caller said when the app asked to send notifications (migration 294).
 * Only counted; nothing in the app depends on it.
 */
const Schema = z.object({
  place: z.enum(['signup', 'opening', 'verified', 'moment']),
  answer: z.enum(['allowed', 'refused', 'not_now', 'settings']),
  platform: z.enum(['ios', 'android']).optional(),
  appVersion: z.string().max(32).optional(),
});

export async function POST(req: Request) {
  try {
    const auth = await withAuth(req);
    if (!auth.ok) return auth.res;
    const limited = await enforceRateLimit(req, { bucket: 'push:answer', limit: 20, windowMs: 60_000, key: auth.user.id });
    if (limited) return limited;
    const parsed = Schema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) return NextResponse.json({ ok: false }, { status: 400 });
    const admin = serviceRoleClient() as any;
    if (!admin) return NextResponse.json({ ok: false });
    const { place, answer, platform, appVersion } = parsed.data;
    const agent = platformFromUserAgent(req.headers.get('user-agent'));
    const { error } = await admin.from('push_answers').insert({
      user_id: auth.user.id, place, answer, app_version: appVersion ?? null,
      platform: platform ?? (agent === 'ios' || agent === 'android' ? agent : 'unknown'),
    });
    if (error) console.error('[push-answer] not stored for', auth.user.id, error.message);
    return NextResponse.json({ ok: !error });
  } catch (error) {
    return jsonError(500, 'Could not record that', error);
  }
}
