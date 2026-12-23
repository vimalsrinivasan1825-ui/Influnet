import { NextResponse } from 'next/server';
import { z } from 'zod';
import { withAuth, jsonError } from '@/lib/api';
import { enforceRateLimit } from '@/lib/rate-limit';
import { serviceRoleClient } from '@/lib/supabase/service';
import { subscriptionsEnabled } from '@/lib/entitlements';

/**
 * Manual subscription requests (migration 212).
 *
 * A creator who would rather pay the team directly asks here; the team calls
 * them, takes the money, and approves the request from the console, which
 * grants Pro for the agreed months.
 *
 * GET    → { request }  the caller's latest request, or null
 * POST   { months?, contactPhone?, note? } → { request }
 * DELETE → { ok }       withdraw the caller's open request
 *
 * Users only ever READ their own rows through RLS; writes go through here with
 * the service role, so a user cannot set their own request to `approved`.
 */
const Body = z.object({
  months: z.number().int().min(1).max(24).optional(),
  contactPhone: z.string().trim().max(40).optional(),
  note: z.string().trim().max(1000).optional(),
});

const COLUMNS = 'id, months, contact_phone, note, status, created_at, updated_at, handled_at';

export async function GET(req: Request) {
  try {
    const auth = await withAuth(req);
    if (!auth.ok) return auth.res;
    const { data, error } = await auth.supabase
      .from('subscription_requests')
      .select(COLUMNS)
      .eq('user_id', auth.user.id)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) return jsonError(500, 'Could not load your request', error);
    return NextResponse.json({ request: data ?? null }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    return jsonError(500, 'Could not load your request', error);
  }
}

export async function POST(req: Request) {
  try {
    const auth = await withAuth(req);
    if (!auth.ok) return auth.res;
    const { user, role } = auth;

    const limited = await enforceRateLimit(req, {
      bucket: 'billing:request',
      limit: 5,
      windowMs: 60 * 60_000,
      key: user.id,
    });
    if (limited) return limited;

    if (!subscriptionsEnabled()) return jsonError(409, 'Plans are not available yet');
    if (role !== 'influencer') return jsonError(403, 'Pro is for creator accounts');

    const parsed = Body.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) return jsonError(400, parsed.error.issues[0]?.message ?? 'Validation failed');

    const admin = serviceRoleClient();
    if (!admin) return jsonError(503, 'Requests are unavailable right now');

    const { data, error } = await admin
      .from('subscription_requests')
      .insert({
        user_id: user.id,
        months: parsed.data.months ?? 1,
        contact_phone: parsed.data.contactPhone || null,
        note: parsed.data.note || null,
      })
      .select(COLUMNS)
      .single();
    if (error) {
      if ((error as { code?: string }).code === '23505') {
        return jsonError(409, 'You already have a request open. The team will reach out soon.');
      }
      return jsonError(500, 'Could not send your request', error);
    }
    return NextResponse.json({ request: data }, { status: 201 });
  } catch (error) {
    return jsonError(500, 'Could not send your request', error);
  }
}

export async function DELETE(req: Request) {
  try {
    const auth = await withAuth(req);
    if (!auth.ok) return auth.res;
    const admin = serviceRoleClient();
    if (!admin) return jsonError(503, 'Requests are unavailable right now');
    const { data, error } = await admin
      .from('subscription_requests')
      .update({ status: 'cancelled' })
      .eq('user_id', auth.user.id)
      .in('status', ['pending', 'contacted'])
      .select('id');
    if (error) return jsonError(500, 'Could not withdraw your request', error);
    if (!data?.length) return jsonError(404, 'You have no open request');
    return NextResponse.json({ ok: true });
  } catch (error) {
    return jsonError(500, 'Could not withdraw your request', error);
  }
}
