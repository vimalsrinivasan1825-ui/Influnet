import { z } from 'zod';
import { adminJson, jsonError, withSuperAdmin } from '@/lib/api';
import { auditAdmin } from '@/lib/admin-audit';

/**
 * Changes the Instagram link checks: mode, paid checks, daily cap, resume (migration 253).
 *
 * PATCH { mode?, paid_on?, daily_cap_usd?, resume? }. Super admin only: it decides
 * what is spent. The report itself is /api/admin/insights/instagram_links.
 *
 * There is no mode that acts on a creator: only 'off' and 'report' exist.
 */
const Change = z.object({
  mode: z.enum(['off', 'report']),
  paid_on: z.boolean(),
  daily_cap_usd: z.number().min(0).max(5),
  resume: z.boolean(),
}).partial().strict().refine((v) => Object.keys(v).length > 0, 'Nothing to change');

export async function PATCH(req: Request) {
  try {
    const auth = await withSuperAdmin(req);
    if (!auth.ok) return auth.res;
    const parsed = Change.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return jsonError(400, parsed.error.issues[0]?.message ?? 'Validation failed');
    const { mode, paid_on, daily_cap_usd, resume } = parsed.data;
    const { error } = await auth.supabase.rpc('instagram_link_set', {
      p_by: auth.user.id,
      p_mode: mode ?? null,
      p_paid_on: paid_on ?? null,
      p_daily_cap_usd: daily_cap_usd ?? null,
      p_resume: resume ?? false,
    });
    if (error) return jsonError(500, 'Could not save that', error);
    await auditAdmin({ actorId: auth.user.id, actorEmail: auth.user.email, action: 'instagram_link_settings_updated', targetType: 'instagram_link', metadata: parsed.data, req });
    return adminJson(req, { ok: true });
  } catch (error) {
    return jsonError(500, 'Could not save that', error);
  }
}
