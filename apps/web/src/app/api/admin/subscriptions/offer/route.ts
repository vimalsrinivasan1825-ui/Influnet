import { z } from 'zod';
import { adminJson, jsonError, withAdmin, withSuperAdmin } from '@/lib/api';
import { auditAdmin } from '@/lib/admin-audit';

/**
 * The special price for Pro: one payment for a longer time, for the first so many
 * customers (migration 280).
 *
 * GET → { offer: { enabled, price_paise, period_days, max_customers, ends_at,
 *         paid, held, open }, normal: { price_paise, period_days }, gst_percent, can_edit }
 *         Prices here are before GST, which is added when somebody pays.
 *         `held`: checkouts open right now and requests still being paid.
 * PUT { enabled, price_paise, period_days, max_customers, ends_at } → { ok }
 *         super admin only: it changes what customers are charged. What somebody
 *         already bought, or has open at the old price, stays as it was.
 */
const Body = z.object({
  enabled: z.boolean(),
  price_paise: z.number().int().min(100, 'The price must be at least 1 rupee').max(100_000_000, 'That price is too large'),
  period_days: z.number().int().min(1, 'It must last at least 1 day').max(731, 'It can last 731 days at most'),
  max_customers: z.number().int().min(1, 'It must be for at least 1 customer').max(1_000_000, 'That is too many customers'),
  ends_at: z.string().datetime({ offset: true }).nullable(),
});

export async function GET(req: Request) {
  try {
    const auth = await withAdmin(req);
    if (!auth.ok) return auth.res;
    const [offer, normal] = await Promise.all([
      auth.supabase.rpc('pro_offer_state'),
      auth.supabase.from('billing_settings').select('pro_price_paise, pro_period_days, pro_gst_percent').maybeSingle(),
    ]);
    if (offer.error || normal.error || !offer.data) return jsonError(500, 'Could not load the offer', offer.error ?? normal.error);
    return adminJson(req, {
      offer: offer.data,
      normal: { price_paise: normal.data?.pro_price_paise ?? null, period_days: normal.data?.pro_period_days ?? null },
      gst_percent: Number(normal.data?.pro_gst_percent ?? 0),
      can_edit: auth.access.tier === 'super',
    });
  } catch (error) {
    return jsonError(500, 'Could not load the offer', error);
  }
}

export async function PUT(req: Request) {
  try {
    const auth = await withSuperAdmin(req);
    if (!auth.ok) return auth.res;
    const parsed = Body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return jsonError(400, parsed.error.issues[0]?.message ?? 'Validation failed');
    const next = parsed.data;

    const [before, normal] = await Promise.all([
      auth.supabase.from('pro_offer').select('enabled, price_paise, period_days, max_customers, ends_at').maybeSingle(),
      auth.supabase.from('billing_settings').select('pro_price_paise, pro_period_days').maybeSingle(),
    ]);
    if (before.error || normal.error || !normal.data) return jsonError(500, 'Could not load the offer', before.error ?? normal.error);
    // Older apps show the normal price and would then charge more than they showed.
    if (next.price_paise > normal.data.pro_price_paise) return jsonError(400, 'The offer cannot cost more than the normal price');
    if (next.period_days < normal.data.pro_period_days) return jsonError(400, 'The offer cannot be shorter than the normal plan');
    if (next.enabled && next.ends_at && Date.parse(next.ends_at) <= Date.now()) return jsonError(400, 'The end date has already passed');

    const { error } = await auth.supabase.from('pro_offer')
      .upsert({ id: true, ...next, updated_by: auth.user.id, updated_at: new Date().toISOString() });
    if (error) return jsonError(500, 'Could not save the offer', error);
    await auditAdmin({
      actorId: auth.user.id, actorEmail: auth.user.email, action: 'pro_offer_updated',
      targetType: 'pro_offer', metadata: { from: before.data, to: next }, req,
    });
    return adminJson(req, { ok: true });
  } catch (error) {
    return jsonError(500, 'Could not save the offer', error);
  }
}
