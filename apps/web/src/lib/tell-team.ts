/**
 * Tells the people who look after one console section that something is waiting:
 * every super admin, and each member with "manage" on that section.
 */
import { ADMIN_MODULES, allows, type AdminAccess } from '@/lib/admin-access';
import { notifyUser, type NotificationType } from '@/lib/notify';
import { captureException } from '@/lib/observability';
import { serviceRoleClient } from '@/lib/supabase/service';

/** Never throws: what the customer did is saved whether or not this works. */
export async function tellTeam(section: string, title: string, body: string, opts: { type?: NotificationType; query?: string } = {}): Promise<void> {
  try {
    const admin = serviceRoleClient();
    if (!admin) return;
    const [{ data: supers }, { data: members }] = await Promise.all([
      admin.from('profiles').select('id').eq('role', 'admin').eq('is_super_admin', true),
      admin.from('admin_members').select('user_id, tier, permissions').is('disabled_at', null),
    ]);
    const ids = new Set((supers ?? []).map((p) => p.id as string));
    for (const m of members ?? []) {
      const access = { tier: m.tier, permissions: m.permissions ?? {}, hiddenFields: [] } as AdminAccess;
      if (allows(access, section, 'manage')) ids.add(m.user_id as string);
    }
    const link = ADMIN_MODULES.find((m) => m.key === section)!.pages[0] + (opts.query ?? '');
    await Promise.all([...ids].map((userId) => notifyUser({ userId, type: opts.type ?? 'reminder', title, body, link })));
  } catch (e) {
    captureException(e, { tags: { step: 'tell-team', section } });
  }
}
