import { z } from 'zod';
import { adminJson, jsonError, withAdmin } from '@/lib/api';
import { auditAdmin } from '@/lib/admin-audit';

/**
 * The cards that come up when the app opens (migration 245).
 *
 * POST   { card }                 → a new one
 * PATCH  { id, card } | { settings } → change one, or the rules, the short signup and Inzu (super admin)
 * DELETE ?id=                     → remove one, with its history
 */
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable();
const Card = z.object({
  title: z.string().trim().min(1).max(60),
  body: z.string().trim().min(1).max(160),
  button: z.string().trim().min(1).max(24),
  link: z.string().max(200).regex(/^\/dashboard[A-Za-z0-9/_\-?=&.%]*$/, 'The link has to start with /dashboard'),
  art: z.string().regex(/^[a-z_]{1,30}$/),
  audience: z.enum(['all', 'creators', 'brands']),
  need: z.enum(['verify', 'price', 'work', 'place', 'about', 'languages', 'photo', 'portfolio', 'campaigns', 'first_campaign', 'new_designs', 'new_links', 'new_outside', 'new_search', 'niche_design', 'business_proof', 'first_request']).nullable(),
  priority: z.number().int().min(1).max(100),
  every_hours: z.number().int().min(1).max(2160),
  max_shows: z.number().int().min(1).max(100).nullable(),
  starts_on: day,
  ends_on: day,
  active: z.boolean(),
}).strict();
const Settings = z.object({
  mode: z.enum(['off', 'test', 'everyone']),
  gap_minutes: z.number().int().min(0).max(10080),
  daily_max: z.number().int().min(1).max(50),
  setup_gap_minutes: z.number().int().min(0).max(10080),
  setup_daily_max: z.number().int().min(1).max(50),
  verify_days: z.number().int().min(1).max(60),
  short_signup: z.boolean(),
  inzu: z.boolean(),
}).partial().strict().refine((v) => Object.keys(v).length > 0, 'Nothing to change');
const id = z.string().uuid();
const Change = z.union([z.object({ id, card: Card.partial() }).strict(), z.object({ settings: Settings }).strict()]);

const problem = (e: z.ZodError) => jsonError(400, e.issues[0]?.message ?? 'Validation failed');
/** 23514: a CHECK the form did not catch, such as an end before the start. */
const failed = (error: { code?: string }) => (error.code === '23514' ? jsonError(400, 'Check the dates and the text lengths') : jsonError(500, 'Could not save that', error));

export async function POST(req: Request) {
  try {
    const auth = await withAdmin(req);
    if (!auth.ok) return auth.res;
    const parsed = z.object({ card: Card }).safeParse(await req.json().catch(() => null));
    if (!parsed.success) return problem(parsed.error);
    const { data, error } = await auth.supabase.from('app_cards').insert({ ...parsed.data.card, created_by: auth.user.id }).select('id').single();
    if (error) return failed(error);
    await auditAdmin({ actorId: auth.user.id, actorEmail: auth.user.email, action: 'app_card_saved', targetId: data.id, targetType: 'app_card', metadata: parsed.data.card, req });
    return adminJson(req, { ok: true, id: data.id });
  } catch (error) {
    return jsonError(500, 'Could not save that', error);
  }
}

export async function PATCH(req: Request) {
  try {
    const auth = await withAdmin(req);
    if (!auth.ok) return auth.res;
    const parsed = Change.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return problem(parsed.error);
    const now = new Date().toISOString();
    if ('settings' in parsed.data) {
      if (auth.access.tier !== 'super') return jsonError(403, 'Only a super admin can change this');
      const { short_signup, inzu, ...rules } = parsed.data.settings;
      for (const [key, enabled] of [['short_signup', short_signup], ['inzu', inzu]] as const) {
        if (enabled === undefined) continue;
        // Reaches phones within about two minutes: 45s here, 60s in the app's config.
        const flag = await auth.supabase.from('feature_flags').upsert({ key, enabled, description: 'Set from App cards & signup in the console' }, { onConflict: 'key' });
        if (flag.error) return failed(flag.error);
      }
      const { error } = await auth.supabase.from('app_card_settings').update({ ...rules, updated_by: auth.user.id, updated_at: now }).eq('id', true);
      if (error) return failed(error);
      await auditAdmin({ actorId: auth.user.id, actorEmail: auth.user.email, action: 'app_card_settings_updated', targetType: 'app_card', metadata: parsed.data.settings, req });
      return adminJson(req, { ok: true });
    }
    const { data, error } = await auth.supabase.from('app_cards').update({ ...parsed.data.card, updated_at: now }).eq('id', parsed.data.id).select('id');
    if (error) return failed(error);
    if (!data?.length) return jsonError(404, 'That card is gone');
    await auditAdmin({ actorId: auth.user.id, actorEmail: auth.user.email, action: 'app_card_saved', targetId: parsed.data.id, targetType: 'app_card', metadata: parsed.data.card, req });
    return adminJson(req, { ok: true });
  } catch (error) {
    return jsonError(500, 'Could not save that', error);
  }
}

export async function DELETE(req: Request) {
  try {
    const auth = await withAdmin(req);
    if (!auth.ok) return auth.res;
    const parsed = id.safeParse(new URL(req.url).searchParams.get('id'));
    if (!parsed.success) return jsonError(400, 'Which card?');
    const { data, error } = await auth.supabase.from('app_cards').delete().eq('id', parsed.data).select('id, title');
    if (error) return failed(error);
    if (!data?.length) return jsonError(404, 'That card is gone');
    await auditAdmin({ actorId: auth.user.id, actorEmail: auth.user.email, action: 'app_card_deleted', targetId: parsed.data, targetType: 'app_card', metadata: { title: data[0].title }, req });
    return adminJson(req, { ok: true });
  } catch (error) {
    return jsonError(500, 'Could not delete that', error);
  }
}
