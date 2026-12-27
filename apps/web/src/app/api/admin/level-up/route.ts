import { z } from 'zod';
import { adminJson, callerClient, jsonError, withAdmin } from '@/lib/api';
import { auditAdmin } from '@/lib/admin-audit';

/**
 * Level Up (migration 216). The creators list is the `level_up` insight report.
 *
 * GET    ?user_id=&offset=                  → { total, rows, badges, levels }: one
 *                                             creator's stars, and when each badge and
 *                                             level was reached
 * PATCH  { enabled }                        → { settings }. SUPER ADMIN ONLY: every
 *                                             creator and brand sees the change.
 * POST   { star_id, removed, reason? }      → { ok }: take a star back, or give it
 *                                             back. A reason is needed to remove one.
 */
const SettingsSchema = z.object({ enabled: z.boolean() }).strict();
const StarSchema = z
  .object({ star_id: z.number().int().positive(), removed: z.boolean(), reason: z.string().trim().max(300).optional() })
  .strict()
  .refine((v) => !v.removed || !!v.reason, 'Say why this star is being removed');

export async function GET(req: Request) {
  try {
    const auth = await withAdmin(req);
    if (!auth.ok) return auth.res;
    const q = new URL(req.url).searchParams;
    const userId = z.string().uuid().safeParse(q.get('user_id'));
    if (!userId.success) return jsonError(400, 'A creator is required');
    const { data, error } = await (callerClient(req).rpc as any)('admin_level_up_history', {
      p_user: userId.data, p_limit: 50, p_offset: Math.max(0, Math.trunc(Number(q.get('offset')) || 0)),
    });
    if (error) return jsonError(500, 'Could not load those stars', error);
    return adminJson(req, data);
  } catch (error) {
    return jsonError(500, 'Could not load those stars', error);
  }
}

export async function PATCH(req: Request) {
  try {
    const auth = await withAdmin(req);
    if (!auth.ok) return auth.res;
    if (auth.access.tier !== 'super') return jsonError(403, 'Only a super admin can switch Level Up on or off');
    const parsed = SettingsSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return jsonError(400, 'On or off is required');
    const { data, error } = await auth.supabase
      .from('level_up_settings')
      .update({ enabled: parsed.data.enabled, updated_by: auth.user.id })
      .eq('id', true)
      .select('enabled, started_at')
      .maybeSingle();
    if (error || !data) return jsonError(500, 'Could not change the switch', error);
    await auditAdmin({
      actorId: auth.user.id, actorEmail: auth.user.email, action: parsed.data.enabled ? 'level_up_enabled' : 'level_up_disabled',
      targetType: 'level_up', metadata: parsed.data, req,
    });
    return adminJson(req, { settings: data });
  } catch (error) {
    return jsonError(500, 'Could not change the switch', error);
  }
}

export async function POST(req: Request) {
  try {
    const auth = await withAdmin(req);
    if (!auth.ok) return auth.res;
    const parsed = StarSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return jsonError(400, parsed.error.issues[0]?.message ?? 'Validation failed');
    const { star_id, removed, reason } = parsed.data;
    const { data, error } = await (callerClient(req).rpc as any)('admin_set_star_removed', {
      p_star: star_id, p_removed: removed, p_reason: reason ?? null,
    });
    if (error) return jsonError(500, 'Could not change that star', error);
    if (!data) return jsonError(409, removed ? 'That star was already removed' : 'That star is already counted');
    await auditAdmin({
      actorId: auth.user.id, actorEmail: auth.user.email, action: removed ? 'star_removed' : 'star_restored',
      targetId: data as string, targetType: 'user', metadata: { star_id, reason: reason ?? null }, req,
    });
    return adminJson(req, { ok: true });
  } catch (error) {
    return jsonError(500, 'Could not change that star', error);
  }
}
