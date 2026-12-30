import { z } from 'zod';
import { adminJson, jsonError, withAdmin } from '@/lib/api';
import { auditAdmin } from '@/lib/admin-audit';

/**
 * Page designs (migration 255), part of Level Up.
 *
 * GET              → { mode, designs }. `mode` is null where the database has
 *                    no page designs yet.
 * PATCH { mode }   → { mode }. 'off' | 'test' | 'everyone'. SUPER ADMIN ONLY:
 *                    it changes creators' public pages.
 */
const Body = z.object({ mode: z.enum(['off', 'test', 'everyone']) }).strict();

export async function GET(req: Request) {
  try {
    const auth = await withAdmin(req);
    if (!auth.ok) return auth.res;
    const [settings, designs] = await Promise.all([
      auth.supabase.from('page_design_settings').select('mode, updated_at').eq('id', true).maybeSingle(),
      auth.supabase.from('page_designs').select('key, stars, available, sort').order('sort'),
    ]);
    const missing = settings.error?.code === '42P01' || settings.error?.code === 'PGRST205';
    if (missing) return adminJson(req, { mode: null, designs: [] });
    if (settings.error || designs.error) return jsonError(500, 'Could not load page designs', settings.error ?? designs.error);
    return adminJson(req, { mode: settings.data?.mode ?? 'off', designs: designs.data ?? [] });
  } catch (error) {
    return jsonError(500, 'Could not load page designs', error);
  }
}

export async function PATCH(req: Request) {
  try {
    const auth = await withAdmin(req);
    if (!auth.ok) return auth.res;
    if (auth.access.tier !== 'super') return jsonError(403, 'Only a super admin can change who gets page designs');
    const parsed = Body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return jsonError(400, 'Choose off, test accounts or everyone');
    const { data, error } = await auth.supabase
      .from('page_design_settings')
      .update({ mode: parsed.data.mode, updated_by: auth.user.id })
      .eq('id', true)
      .select('mode')
      .maybeSingle();
    if (error || !data) return jsonError(500, 'Could not change the switch', error);
    await auditAdmin({
      actorId: auth.user.id, actorEmail: auth.user.email, action: 'page_designs_switched',
      targetType: 'level_up', metadata: parsed.data, req,
    });
    return adminJson(req, { mode: data.mode });
  } catch (error) {
    return jsonError(500, 'Could not change the switch', error);
  }
}
