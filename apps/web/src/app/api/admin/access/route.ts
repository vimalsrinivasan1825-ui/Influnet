import { z } from 'zod';
import { adminJson, callerClient, jsonError, withAdmin } from '@/lib/api';
import { auditAdmin } from '@/lib/admin-audit';

/**
 * Login limits, given by Influnet (migration 210). The list itself is the
 * `access` insight report.
 *
 * PATCH  { enforced?, free_mobile?, free_web?, pro_mobile?, pro_web? }
 *          → the standard limits. SUPER ADMIN ONLY: switching `enforced` on
 *            signs real people out.
 * POST   { user_id, mobile_limit, web_limit, note?, expires_at? }
 *          → give one account its own limits
 * DELETE { user_id } | { session_id }
 *          → take those limits back | sign one device out
 *
 * Giving and taking access is a super admin's job. An admin or staff member
 * holding this section can look, and can sign a device out.
 */
const n = z.number().int().min(1).max(50);
const SettingsSchema = z
  .object({ enforced: z.boolean(), free_mobile: n, free_web: n, pro_mobile: n, pro_web: n })
  .partial()
  .strict()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to change');
const GrantSchema = z.object({
  user_id: z.string().uuid(),
  mobile_limit: n,
  web_limit: n,
  note: z.string().max(500).optional(),
  expires_at: z.string().datetime({ offset: true }).nullable().optional(),
});
const DeleteSchema = z.union([
  z.object({ session_id: z.string().uuid() }).strict(),
  z.object({ user_id: z.string().uuid() }).strict(),
]);

const SUPER_ONLY = 'Only a super admin can change login limits';

export async function PATCH(req: Request) {
  try {
    const auth = await withAdmin(req);
    if (!auth.ok) return auth.res;
    if (auth.access.tier !== 'super') return jsonError(403, SUPER_ONLY);
    const parsed = SettingsSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return jsonError(400, parsed.error.issues[0]?.message ?? 'Validation failed');

    const { data, error } = await auth.supabase
      .from('account_access_settings')
      .update({ ...parsed.data, updated_by: auth.user.id, updated_at: new Date().toISOString() })
      .eq('id', true)
      .select('enforced, free_mobile, free_web, pro_mobile, pro_web')
      .maybeSingle();
    if (error || !data) return jsonError(500, 'Could not save the limits', error);
    await auditAdmin({
      actorId: auth.user.id, actorEmail: auth.user.email, action: 'access_settings_updated',
      targetType: 'access', metadata: parsed.data, req,
    });
    return adminJson(req, { settings: data });
  } catch (error) {
    return jsonError(500, 'Could not save the limits', error);
  }
}

export async function POST(req: Request) {
  try {
    const auth = await withAdmin(req);
    if (!auth.ok) return auth.res;
    if (auth.access.tier !== 'super') return jsonError(403, SUPER_ONLY);
    const parsed = GrantSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return jsonError(400, parsed.error.issues[0]?.message ?? 'Validation failed');
    const b = parsed.data;
    if (b.expires_at && new Date(b.expires_at).getTime() <= Date.now()) {
      return jsonError(400, 'The end date must be in the future');
    }

    const { data: person } = await auth.supabase.from('profiles').select('id, role').eq('id', b.user_id).maybeSingle();
    if (!person || person.role === 'admin') return jsonError(404, 'No customer account with that id');

    const { error } = await auth.supabase.from('account_access_grants').upsert({
      user_id: b.user_id, mobile_limit: b.mobile_limit, web_limit: b.web_limit,
      note: b.note?.trim() || null, expires_at: b.expires_at ?? null,
      granted_by: auth.user.id, updated_at: new Date().toISOString(),
    }, { onConflict: 'user_id' });
    if (error) return jsonError(500, 'Could not save that access', error);
    await auditAdmin({
      actorId: auth.user.id, actorEmail: auth.user.email, action: 'access_granted',
      targetId: b.user_id, targetType: 'user',
      metadata: { mobile_limit: b.mobile_limit, web_limit: b.web_limit, expires_at: b.expires_at ?? null }, req,
    });
    return adminJson(req, { ok: true });
  } catch (error) {
    return jsonError(500, 'Could not save that access', error);
  }
}

export async function DELETE(req: Request) {
  try {
    const auth = await withAdmin(req);
    if (!auth.ok) return auth.res;
    const parsed = DeleteSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return jsonError(400, 'A user or a device is required');

    if ('session_id' in parsed.data) {
      const { data, error } = await (callerClient(req).rpc as any)('admin_end_account_session', { p_session: parsed.data.session_id });
      if (error) return jsonError(500, 'Could not sign that device out', error);
      if (!data) return jsonError(404, 'That device is no longer signed in');
      await auditAdmin({
        actorId: auth.user.id, actorEmail: auth.user.email, action: 'access_session_ended',
        targetId: data as string, targetType: 'user', req,
      });
      return adminJson(req, { ok: true });
    }

    if (auth.access.tier !== 'super') return jsonError(403, SUPER_ONLY);
    const { data, error } = await auth.supabase
      .from('account_access_grants').delete().eq('user_id', parsed.data.user_id).select('user_id');
    if (error) return jsonError(500, 'Could not remove that access', error);
    if (!data?.length) return jsonError(404, 'That account has no special limits');
    await auditAdmin({
      actorId: auth.user.id, actorEmail: auth.user.email, action: 'access_revoked',
      targetId: parsed.data.user_id, targetType: 'user', req,
    });
    return adminJson(req, { ok: true });
  } catch (error) {
    return jsonError(500, 'Could not remove that access', error);
  }
}
