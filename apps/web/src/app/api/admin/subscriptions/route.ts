import { adminJson, hiddenAdminFor, jsonError, withAdmin } from '@/lib/api';
import { auditAdmin } from '@/lib/admin-audit';
import { z } from 'zod';
import { invalidateEntitlements } from '@/lib/entitlements';

/**
 * Manual Pro subscriptions (migration 208).
 *
 * An admin grants Pro for a fixed window without Razorpay. It writes the same
 * `subscriptions` row the webhook does, so current_tier() — the gate every
 * feature asks — needs no special case: the grant is live from `starts_at`
 * until `current_period_end`.
 *
 * GET    ?q=<email|name>  → manual grants (and the match, if q is given)
 * POST   { email | user_id, starts_at, ends_at, note? }  → grant / change
 * DELETE { user_id }      → end a manual grant now
 *
 * Section `subscribers`: GET needs view, POST/DELETE need manage (withAdmin).
 * Only `manual` rows are ever touched here — a Razorpay-backed subscription is
 * never overwritten from this screen.
 */

const GrantSchema = z
  .object({
    email: z.string().email().optional(),
    user_id: z.string().uuid().optional(),
    starts_at: z.string().datetime({ offset: true }),
    ends_at: z.string().datetime({ offset: true }),
    note: z.string().max(500).optional(),
  })
  .refine((v) => v.email || v.user_id, { message: 'email or user_id is required' });

export async function GET(req: Request) {
  try {
    const auth = await withAdmin(req);
    if (!auth.ok) return auth.res;
    const { supabase } = auth;

    const { data, error } = await supabase
      .from('subscriptions')
      .select('user_id, status, starts_at, current_period_end, grant_note, granted_by, updated_at')
      .eq('manual', true)
      .order('updated_at', { ascending: false })
      .limit(200);
    if (error) return jsonError(500, 'Could not load manual subscriptions', error);

    const ids = (data ?? []).map((r: any) => r.user_id);
    const { data: people } = ids.length
      ? await supabase.from('profiles').select('id, name, email, role').in('id', ids)
      : { data: [] };
    const byId = new Map<string, any>((people ?? []).map((p: any) => [p.id as string, p]));

    return adminJson(req, {
      grants: (data ?? []).map((r: any) => ({
        ...r,
        name: byId.get(r.user_id)?.name ?? null,
        email: byId.get(r.user_id)?.email ?? null,
        role: byId.get(r.user_id)?.role ?? null,
      })),
    });
  } catch (error) {
    return jsonError(500, 'Could not load manual subscriptions', error);
  }
}

export async function POST(req: Request) {
  try {
    const auth = await withAdmin(req);
    if (!auth.ok) return auth.res;
    const { supabase, user } = auth;

    const parsed = GrantSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return jsonError(400, parsed.error.issues[0]?.message ?? 'Validation failed');
    }
    const body = parsed.data;

    const starts = new Date(body.starts_at);
    const ends = new Date(body.ends_at);
    if (!(ends.getTime() > starts.getTime())) {
      return jsonError(400, 'The end date must be after the start date');
    }

    // Resolve the person. Email match is exact and case-insensitive.
    let q = supabase.from('profiles').select('id, name, email, role').limit(2);
    q = body.user_id ? q.eq('id', body.user_id) : q.ilike('email', body.email!.trim());
    const { data: found, error: findErr } = await q;
    if (findErr) return jsonError(500, 'Could not look up that account', findErr);
    if (!found || found.length === 0 || found[0].id === hiddenAdminFor(req)?.id) return jsonError(404, 'No account with that email');
    if (found.length > 1) return jsonError(409, 'More than one account matches');
    const target = found[0] as { id: string; name: string | null; email: string | null; role: string };

    // Pro is creator-only (migration 192) — a grant to a business would be inert.
    if (target.role !== 'influencer') {
      return jsonError(400, 'Pro applies to creator accounts only');
    }

    // Never overwrite a live Razorpay-backed subscription.
    // Never overwrite a live autopay subscription (Razorpay or Google Play).
    const { data: existing } = await supabase
      .from('subscriptions')
      .select('manual, provider, razorpay_subscription_id, status, current_period_end')
      .eq('user_id', target.id)
      .maybeSingle();
    const autopayLive =
      existing && !existing.manual &&
      (existing.razorpay_subscription_id ||
        (existing.provider === 'google_play' && existing.status === 'active' &&
          existing.current_period_end && new Date(existing.current_period_end) > new Date()));
    if (autopayLive) {
      return jsonError(409, 'This account has a paid subscription; it cannot be replaced manually');
    }

    const { error } = await supabase.from('subscriptions').upsert(
      {
        user_id: target.id,
        tier: 'pro',
        status: 'active',
        manual: true,
        provider: 'manual',
        auto_renewing: false,
        starts_at: starts.toISOString(),
        current_period_end: ends.toISOString(),
        grace_until: null,
        cancel_at_period_end: true,
        granted_by: user.id,
        grant_note: body.note?.trim() || null,
      },
      { onConflict: 'user_id' },
    );
    if (error) return jsonError(500, 'Could not save the subscription', error);
    invalidateEntitlements(target.id);

    await auditAdmin({
      actorId: user.id,
      actorEmail: user.email,
      action: 'user_updated',
      targetId: target.id,
      targetType: 'subscription',
      metadata: { manual_pro: true, starts_at: starts.toISOString(), ends_at: ends.toISOString() },
      req,
    });

    return adminJson(req, { ok: true, user: { id: target.id, name: target.name, email: target.email } });
  } catch (error) {
    return jsonError(500, 'Could not save the subscription', error);
  }
}

export async function DELETE(req: Request) {
  try {
    const auth = await withAdmin(req);
    if (!auth.ok) return auth.res;
    const { supabase, user } = auth;

    const parsed = z.object({ user_id: z.string().uuid() }).safeParse(await req.json().catch(() => null));
    if (!parsed.success) return jsonError(400, 'user_id is required');

    const { data, error } = await supabase
      .from('subscriptions')
      .update({ current_period_end: new Date().toISOString(), grace_until: null, status: 'cancelled' })
      .eq('user_id', parsed.data.user_id)
      .eq('manual', true)
      .select('user_id');
    if (error) return jsonError(500, 'Could not end the subscription', error);
    if (!data || data.length === 0) return jsonError(404, 'No manual subscription for that account');
    invalidateEntitlements(parsed.data.user_id);

    await auditAdmin({
      actorId: user.id,
      actorEmail: user.email,
      action: 'user_updated',
      targetId: parsed.data.user_id,
      targetType: 'subscription',
      metadata: { manual_pro: false },
      req,
    });
    return adminJson(req, { ok: true });
  } catch (error) {
    return jsonError(500, 'Could not end the subscription', error);
  }
}
