import { z } from 'zod';
import { adminJson, adminNoRoute, jsonError, withSuperAdmin } from '@/lib/api';
import { auditAdmin } from '@/lib/admin-audit';

/**
 * What the owner knows and no service tells us: price, renewal date and plan
 * limits, used by the morning service summary (migration 257). Super admin only.
 *
 *   GET    every service's record.
 *   PATCH  { key, price, currency, cycle, renews_on, monthly_limit, daily_limit, low_mark, storage_limit_mb }
 *          — an empty field is cleared, never filled in.
 */

const COLUMNS = 'key, name, price, currency, cycle, renews_on, monthly_limit, daily_limit, low_mark, storage_limit_mb';

const whole = z.number().int().positive().max(100_000_000).nullable();
const Plan = z.object({
  key: z.string().min(1).max(40),
  price: z.number().min(0).max(100_000_000).nullable(),
  currency: z.enum(['USD', 'INR']).nullable(),
  cycle: z.enum(['monthly', 'yearly']).nullable(),
  renews_on: z.string().date().nullable(),
  monthly_limit: whole,
  daily_limit: whole,
  low_mark: whole,
  storage_limit_mb: whole.optional(),
}).refine((p) => p.price === null || p.currency !== null, { message: 'A price needs a currency' });

export async function GET(req: Request) {
  try {
    const auth = await withSuperAdmin(req);
    if (!auth.ok) return auth.res;
    const { data, error } = await auth.supabase.from('service_plans').select(COLUMNS).order('sort');
    // Before migration 257 there is nothing to edit, which is not an error.
    if (error?.code === 'PGRST205' || error?.code === '42P01') return adminJson(req, { available: false, plans: [] });
    if (error) return jsonError(500, 'Could not read the service plans', error);
    return adminJson(req, { available: true, plans: data ?? [] });
  } catch (error) {
    return jsonError(500, 'Could not read the service plans', error);
  }
}

export async function PATCH(req: Request) {
  try {
    const auth = await withSuperAdmin(req);
    if (!auth.ok) return auth.res;
    const parsed = Plan.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return jsonError(400, parsed.error.issues[0]?.message ?? 'Check the fields');
    const { key, ...fields } = parsed.data;
    const { error } = await auth.supabase.from('service_plans')
      .update({ ...fields, updated_by: auth.user.id, updated_at: new Date().toISOString() })
      .eq('key', key);
    if (error) return jsonError(500, 'Could not save', error);
    await auditAdmin({ actorId: auth.user.id, actorEmail: auth.user.email, action: 'service_plan_changed', targetType: 'service_plans', metadata: { key, ...fields }, req });
    return adminJson(req, { ok: true });
  } catch (error) {
    return jsonError(500, 'Could not save', error);
  }
}

// Every method answers, as at an address that does not exist (lib/admin-owner.ts).
export { adminNoRoute as POST, adminNoRoute as PUT, adminNoRoute as DELETE };
