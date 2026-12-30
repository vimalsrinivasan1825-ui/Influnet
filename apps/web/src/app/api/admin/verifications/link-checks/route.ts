import { z } from 'zod';
import { adminJson, jsonError, withSuperAdmin } from '@/lib/api';
import { auditAdmin } from '@/lib/admin-audit';
import { fetchInstagramProfile } from '@/lib/instagram';
import { checkLinkForFree, tellCreator } from '@/lib/instagram-link';

/**
 * The Instagram link checks (migrations 253 and 258). Super admin only: it decides what
 * is spent and what happens to creators. The report is /api/admin/insights/instagram_links.
 *
 * PATCH { mode?, grace_days?, paid_on?, daily_cap_usd?, resume? }
 *   mode: off | report (only write it down) | remind (ask for the link back) |
 *   pause (ask, then end the verification after grace_days). The first time pause is
 *   chosen nobody is paused for two weeks.
 * POST { username, action } for one creator:
 *   check   read their Instagram now (one paid lookup) and act on the answer
 *   extend  a week more; restore: give the verification back
 *   remove, pause  pretend, to see the screens. Test accounts only.
 */
const Change = z.object({
  mode: z.enum(['off', 'report', 'remind', 'pause']),
  grace_days: z.number().int().min(7).max(60),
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
    const { mode, grace_days, paid_on, daily_cap_usd, resume } = parsed.data;
    const { error } = await auth.supabase.rpc('instagram_link_set', {
      p_by: auth.user.id,
      p_mode: mode ?? null,
      p_paid_on: paid_on ?? null,
      p_daily_cap_usd: daily_cap_usd ?? null,
      p_resume: resume ?? false,
      p_grace_days: grace_days ?? null,
    });
    if (error) return jsonError(500, 'Could not save that', error);
    await auditAdmin({ actorId: auth.user.id, actorEmail: auth.user.email, action: 'instagram_link_settings_updated', targetType: 'instagram_link', metadata: parsed.data, req });
    return adminJson(req, { ok: true });
  } catch (error) {
    return jsonError(500, 'Could not save that', error);
  }
}

const One = z.object({
  username: z.string().trim().min(1).max(40),
  action: z.enum(['check', 'extend', 'restore', 'remove', 'pause']),
}).strict();

const REFUSED: Record<string, [number, string]> = {
  not_found: [404, 'No creator has that Influnet username.'],
  off: [409, 'The link checks are off.'],
  test_only: [403, 'Only test accounts can be used to try this.'],
  not_verified: [409, 'They have no verified Instagram.'],
  nothing_to_do: [409, 'They have not been asked for their link.'],
};

export async function POST(req: Request) {
  try {
    const auth = await withSuperAdmin(req);
    if (!auth.ok) return auth.res;
    const parsed = One.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return jsonError(400, parsed.error.issues[0]?.message ?? 'Validation failed');
    const { username, action } = parsed.data;
    const { data, error } = await auth.supabase.rpc('instagram_link_one', { p_username: username, p_action: action === 'check' ? 'find' : action });
    if (error) return jsonError(500, 'Could not do that', error);
    const done = data as { ok: boolean; reason?: string; user_id?: string };
    if (!done.ok || !done.user_id) {
      const [status, message] = REFUSED[done.reason ?? ''] ?? [409, 'Could not do that'];
      return jsonError(status, message);
    }
    const userId = done.user_id;
    if (action === 'check') {
      const { data: expected } = await auth.supabase.rpc('instagram_link_expect', { p_user: userId });
      const handle = (expected as { handle?: string } | null)?.handle;
      if (!handle) return jsonError(409, 'There is nothing to check: the checks are off, or they have no verified Instagram.');
      const profile = await fetchInstagramProfile(handle).catch(() => null);
      if (!profile) return jsonError(503, 'Instagram could not be read just now. Nothing was changed.');
      await checkLinkForFree(userId, profile, 'admin');
    } else if (action === 'remove' || action === 'pause') {
      await tellCreator(auth.supabase, userId);
    }
    const { data: link } = await auth.supabase.rpc('instagram_link_for_app', { p_user: userId });
    await auditAdmin({ actorId: auth.user.id, actorEmail: auth.user.email, action: 'instagram_link_creator', targetType: 'instagram_link', targetId: userId, metadata: { action }, req });
    return adminJson(req, { ok: true, link: link ?? null });
  } catch (error) {
    return jsonError(500, 'Could not do that', error);
  }
}
