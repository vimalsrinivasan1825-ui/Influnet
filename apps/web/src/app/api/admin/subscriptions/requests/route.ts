import { adminJson, jsonError, withAdmin } from '@/lib/api';
import { auditAdmin } from '@/lib/admin-audit';
import { invalidateEntitlements } from '@/lib/entitlements';
import { z } from 'zod';

/**
 * Manual subscription requests, console side (migration 212).
 *
 * GET   ?status=open|all → { requests, counts }
 * PATCH { id, action: 'contacted' | 'decline' | 'approve', note?, starts_at?, ends_at? }
 *
 * `approve` grants Pro for the window given (default: now → now + the months
 * asked for) through the same manual `subscriptions` row as a direct grant
 * (208), and closes the request. Section `subscribers` (path prefix
 * `subscriptions`): GET needs view, PATCH needs manage.
 */
const Patch = z.object({
  id: z.string().uuid(),
  action: z.enum(['contacted', 'decline', 'approve']),
  note: z.string().max(1000).optional(),
  starts_at: z.string().datetime({ offset: true }).optional(),
  ends_at: z.string().datetime({ offset: true }).optional(),
});

export async function GET(req: Request) {
  try {
    const auth = await withAdmin(req);
    if (!auth.ok) return auth.res;
    const { supabase } = auth;
    const status = new URL(req.url).searchParams.get('status') ?? 'open';

    let q = supabase
      .from('subscription_requests')
      .select('id, user_id, months, contact_phone, note, status, admin_note, handled_at, created_at')
      .order('created_at', { ascending: false })
      .limit(300);
    if (status === 'open') q = q.in('status', ['pending', 'contacted']);
    const { data, error } = await q;
    if (error) return jsonError(500, 'Could not load requests', error);

    const ids = [...new Set((data ?? []).map((r: any) => r.user_id))];
    const { data: people } = ids.length
      ? await supabase.from('profiles').select('id, name, email, phone, is_test_user').in('id', ids)
      : { data: [] };
    const byId = new Map<string, any>((people ?? []).map((p: any) => [p.id, p]));

    const { count: open } = await supabase
      .from('subscription_requests')
      .select('id', { count: 'exact', head: true })
      .in('status', ['pending', 'contacted']);

    return adminJson(req, {
      requests: (data ?? []).map((r: any) => ({
        ...r,
        name: byId.get(r.user_id)?.name ?? null,
        email: byId.get(r.user_id)?.email ?? null,
        phone: r.contact_phone || byId.get(r.user_id)?.phone || null,
        is_test_user: !!byId.get(r.user_id)?.is_test_user,
      })),
      counts: { open: open ?? 0 },
    });
  } catch (error) {
    return jsonError(500, 'Could not load requests', error);
  }
}

export async function PATCH(req: Request) {
  try {
    const auth = await withAdmin(req);
    if (!auth.ok) return auth.res;
    const { supabase, user } = auth;

    const parsed = Patch.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return jsonError(400, parsed.error.issues[0]?.message ?? 'Validation failed');
    const body = parsed.data;

    const { data: request, error: readErr } = await supabase
      .from('subscription_requests')
      .select('id, user_id, months, status')
      .eq('id', body.id)
      .maybeSingle();
    if (readErr) return jsonError(500, 'Could not load the request', readErr);
    if (!request) return jsonError(404, 'Request not found');
    if (!['pending', 'contacted'].includes(request.status)) {
      return jsonError(409, 'This request is already closed');
    }

    const now = new Date();
    if (body.action === 'approve') {
      const starts = body.starts_at ? new Date(body.starts_at) : now;
      const ends = body.ends_at
        ? new Date(body.ends_at)
        : new Date(new Date(starts).setMonth(starts.getMonth() + request.months));
      if (!(ends.getTime() > starts.getTime())) return jsonError(400, 'The end date must be after the start date');

      const { data: existing } = await supabase
        .from('subscriptions')
        .select('provider, manual, status, current_period_end')
        .eq('user_id', request.user_id)
        .maybeSingle();
      const paidLive =
        existing && !existing.manual && ['razorpay', 'google_play'].includes(existing.provider ?? '')
        && existing.status === 'active' && existing.current_period_end && new Date(existing.current_period_end) > now;
      if (paidLive) return jsonError(409, 'This account already pays automatically; no manual plan needed');

      const { error } = await supabase.from('subscriptions').upsert(
        {
          user_id: request.user_id,
          tier: 'pro',
          status: 'active',
          manual: true,
          provider: 'manual',
          starts_at: starts.toISOString(),
          current_period_end: ends.toISOString(),
          grace_until: null,
          cancel_at_period_end: true,
          auto_renewing: false,
          granted_by: user.id,
          grant_note: body.note?.trim() || 'Approved subscription request',
        },
        { onConflict: 'user_id' },
      );
      if (error) return jsonError(500, 'Could not grant the subscription', error);
      invalidateEntitlements(request.user_id);
    }

    const status = body.action === 'approve' ? 'approved' : body.action === 'decline' ? 'declined' : 'contacted';
    const { error: updErr } = await supabase
      .from('subscription_requests')
      .update({ status, admin_note: body.note?.trim() || null, handled_by: user.id, handled_at: now.toISOString() })
      .eq('id', body.id);
    if (updErr) return jsonError(500, 'Could not update the request', updErr);

    await auditAdmin({
      actorId: user.id,
      actorEmail: user.email,
      action: 'user_updated',
      targetId: request.user_id,
      targetType: 'subscription',
      metadata: { subscription_request: body.id, status },
      req,
    });
    return adminJson(req, { ok: true, status });
  } catch (error) {
    return jsonError(500, 'Could not update the request', error);
  }
}
