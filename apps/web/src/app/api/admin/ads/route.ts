import { z } from 'zod';
import { adminJson, jsonError, withAdmin } from '@/lib/api';
import { auditAdmin } from '@/lib/admin-audit';

/**
 * Advertising spend, typed in by the team (migration 211). The list is the
 * `ad_spend` insight report. Amounts are in paise.
 *
 * POST   { spent_on, platform, amount_paise, campaign?, impressions?, clicks?, signups?, note? } → { id }
 * PATCH  the same plus { id } → { ok }
 * DELETE { id } → { ok }
 */
const count = z.number().int().min(0).max(2_000_000_000).nullable().optional();
const SpendSchema = z.object({
  spent_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick a date'),
  platform: z.enum(['meta', 'google', 'youtube', 'linkedin', 'x', 'influencer', 'offline', 'other']),
  amount_paise: z.number().int().positive('Enter the amount spent').max(100_000_000_000),
  campaign: z.string().trim().max(160).nullable().optional(),
  impressions: count,
  clicks: count,
  signups: count,
  note: z.string().trim().max(500).nullable().optional(),
});
const PatchSchema = SpendSchema.partial().extend({ id: z.string().uuid() });

const istToday = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);

export async function POST(req: Request) {
  try {
    const auth = await withAdmin(req);
    if (!auth.ok) return auth.res;
    const parsed = SpendSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return jsonError(400, parsed.error.issues[0]?.message ?? 'Validation failed');
    if (parsed.data.spent_on > istToday()) return jsonError(400, 'The date cannot be in the future');
    const { data, error } = await auth.supabase
      .from('ad_spend').insert({ ...parsed.data, created_by: auth.user.id }).select('id').single();
    if (error) return jsonError(500, 'Could not save this spend', error);
    await auditAdmin({
      actorId: auth.user.id, actorEmail: auth.user.email, action: 'ad_spend_added', targetId: data.id, targetType: 'ad_spend',
      metadata: { platform: parsed.data.platform, amount_paise: parsed.data.amount_paise, spent_on: parsed.data.spent_on }, req,
    });
    return adminJson(req, { id: data.id }, { status: 201 });
  } catch (error) {
    return jsonError(500, 'Could not save this spend', error);
  }
}

export async function PATCH(req: Request) {
  try {
    const auth = await withAdmin(req);
    if (!auth.ok) return auth.res;
    const parsed = PatchSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return jsonError(400, parsed.error.issues[0]?.message ?? 'Validation failed');
    const { id, ...changes } = parsed.data;
    if (Object.keys(changes).length === 0) return jsonError(400, 'Nothing to change');
    if (changes.spent_on && changes.spent_on > istToday()) return jsonError(400, 'The date cannot be in the future');
    const { data, error } = await auth.supabase.from('ad_spend').update(changes).eq('id', id).select('id');
    if (error) return jsonError(500, 'Could not save this spend', error);
    if (!data?.length) return jsonError(404, 'That entry is not there any more');
    await auditAdmin({
      actorId: auth.user.id, actorEmail: auth.user.email, action: 'ad_spend_updated', targetId: id, targetType: 'ad_spend',
      metadata: changes, req,
    });
    return adminJson(req, { ok: true });
  } catch (error) {
    return jsonError(500, 'Could not save this spend', error);
  }
}

export async function DELETE(req: Request) {
  try {
    const auth = await withAdmin(req);
    if (!auth.ok) return auth.res;
    const parsed = z.object({ id: z.string().uuid() }).safeParse(await req.json().catch(() => null));
    if (!parsed.success) return jsonError(400, 'An entry is required');
    const { data, error } = await auth.supabase
      .from('ad_spend').delete().eq('id', parsed.data.id).select('platform, amount_paise, spent_on');
    if (error) return jsonError(500, 'Could not delete this spend', error);
    if (!data?.length) return jsonError(404, 'That entry is not there any more');
    await auditAdmin({
      actorId: auth.user.id, actorEmail: auth.user.email, action: 'ad_spend_deleted', targetId: parsed.data.id, targetType: 'ad_spend',
      metadata: data[0], req,
    });
    return adminJson(req, { ok: true });
  } catch (error) {
    return jsonError(500, 'Could not delete this spend', error);
  }
}
