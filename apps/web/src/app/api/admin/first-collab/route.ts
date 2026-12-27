import { z } from 'zod';
import { adminJson, callerClient, jsonError, withAdmin } from '@/lib/api';
import { auditAdmin, type AdminAction } from '@/lib/admin-audit';
import { nudgeNow, remindCollab, reviewViews, startCollabFor } from '@/lib/first-collab';
import { originFromHeaders } from '@/lib/site';

/**
 * First collab and daily reminders (migration 224). The list itself is the
 * `first_collab` insight report.
 *
 * GET    ?user_id=                      → { rows }: one creator's path
 * PATCH  { collab_mode?, nudge_mode?, min_followers?, delay_minutes? }
 *                                       → { ok }. SUPER ADMIN ONLY: it decides who
 *                                         gets messages.
 * POST   { action, user_id, … }         → { ok, outcome?, push? }
 *   start        give one creator the collab now
 *   nudge        send one creator today's most urgent reminder now, or with
 *                about: 'collab' the one about their Influnet collab
 *                (`push` says whether their phone got it)
 *   review       { ok, views?, note? } a screenshot of views
 *   help_done    they have been contacted
 *   reward_done  the free time was added to a paid plan by hand
 *   reset        test accounts only: start again from nothing
 */
const mode = z.enum(['off', 'test', 'everyone']);
const Settings = z
  .object({ collab_mode: mode, nudge_mode: mode, min_followers: z.number().int().min(0).max(100_000_000), delay_minutes: z.number().int().min(0).max(10_080) })
  .partial().strict()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to change');
const user_id = z.string().uuid();
const Action = z.discriminatedUnion('action', [
  z.object({ action: z.literal('start'), user_id }),
  z.object({ action: z.literal('nudge'), user_id, about: z.literal('collab').optional() }),
  z.object({ action: z.literal('review'), user_id, ok: z.boolean(), views: z.number().int().min(0).max(1_000_000_000).optional(), note: z.string().trim().max(300).optional() }),
  z.object({ action: z.literal('help_done'), user_id }),
  z.object({ action: z.literal('reward_done'), user_id }),
  z.object({ action: z.literal('reset'), user_id }),
]);
const AUDIT: Record<z.infer<typeof Action>['action'], AdminAction> = {
  start: 'first_collab_started', nudge: 'nudge_sent_now', review: 'first_collab_reviewed',
  help_done: 'first_collab_help_done', reward_done: 'first_collab_reward_done', reset: 'first_collab_reset',
};

export async function GET(req: Request) {
  try {
    const auth = await withAdmin(req);
    if (!auth.ok) return auth.res;
    const id = user_id.safeParse(new URL(req.url).searchParams.get('user_id'));
    if (!id.success) return jsonError(400, 'A creator is required');
    const { data, error } = await (callerClient(req).rpc as any)('admin_first_collab_history', { p_user: id.data });
    if (error) return jsonError(500, 'Could not load that', error);
    return adminJson(req, data);
  } catch (error) {
    return jsonError(500, 'Could not load that', error);
  }
}

export async function PATCH(req: Request) {
  try {
    const auth = await withAdmin(req);
    if (!auth.ok) return auth.res;
    if (auth.access.tier !== 'super') return jsonError(403, 'Only a super admin can change this');
    const parsed = Settings.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return jsonError(400, parsed.error.issues[0]?.message ?? 'Validation failed');
    const { collab_mode, nudge_mode, ...rules } = parsed.data;
    const stamp = { updated_by: auth.user.id, updated_at: new Date().toISOString() };
    // The timer has to know where to call, and this server knows its own address.
    const timer = await auth.supabase.from('nudge_settings')
      .update({ base_url: originFromHeaders(req.headers), ...(nudge_mode ? { mode: nudge_mode } : {}), ...stamp }).eq('id', true);
    if (timer.error) return jsonError(500, 'Could not save that', timer.error);
    const { error } = await auth.supabase.from('first_collab_settings').update({ ...rules, ...(collab_mode ? { mode: collab_mode } : {}), ...stamp }).eq('id', true);
    if (error) return jsonError(500, 'Could not save that', error);
    await auditAdmin({ actorId: auth.user.id, actorEmail: auth.user.email, action: 'first_collab_settings_updated', targetType: 'first_collab', metadata: parsed.data, req });
    return adminJson(req, { ok: true });
  } catch (error) {
    return jsonError(500, 'Could not save that', error);
  }
}

export async function POST(req: Request) {
  try {
    const auth = await withAdmin(req);
    if (!auth.ok) return auth.res;
    const parsed = Action.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return jsonError(400, parsed.error.issues[0]?.message ?? 'Validation failed');
    const b = parsed.data;
    const sb = auth.supabase;
    let outcome: string | null = null;
    let push: string | undefined;

    switch (b.action) {
      case 'start':
      case 'nudge': {
        const sent = b.action === 'start' ? await startCollabFor(b.user_id) : b.about ? await remindCollab(b.user_id) : await nudgeNow(b.user_id);
        if (!sent) {
          return jsonError(409, b.action === 'start' ? 'This creator already has the collab, or is not a creator'
            : b.about ? 'Their collab is finished, or they do not have one' : 'Nothing to say to them now, or they turned reminders off');
        }
        ({ title: outcome, push } = sent);
        break;
      }
      case 'review':
        if (!b.ok && !b.note) return jsonError(400, 'Say what is wrong, the creator will read it');
        outcome = await reviewViews(b.user_id, b.ok, b.views ?? null, b.note ?? null);
        if (!outcome) return jsonError(409, 'No screenshot is waiting for this creator');
        break;
      case 'help_done':
      case 'reward_done': {
        const { data, error } = b.action === 'help_done'
          ? await sb.from('first_collab_help').update({ status: 'done', handled_by: auth.user.id, handled_at: new Date().toISOString() }).eq('user_id', b.user_id).eq('status', 'open').select('id')
          : await sb.from('first_collabs').update({ reward_manual: false }).eq('user_id', b.user_id).eq('reward_manual', true).select('id');
        if (error) return jsonError(500, 'Could not save that', error);
        if (!data?.length) return jsonError(409, 'That was already done');
        break;
      }
      case 'reset': {
        const { data: person } = await sb.from('profiles').select('is_test_user').eq('id', b.user_id).maybeSingle();
        if (!person?.is_test_user) return jsonError(403, 'Only a test account can start again');
        for (const table of ['first_collab_events', 'first_collab_help', 'nudge_log', 'first_collabs']) {
          const { error } = await sb.from(table).delete().eq('user_id', b.user_id);
          if (error) return jsonError(500, 'Could not reset that account', error);
        }
      }
    }
    await auditAdmin({ actorId: auth.user.id, actorEmail: auth.user.email, action: AUDIT[b.action], targetId: b.user_id, targetType: 'user', metadata: { ...b, outcome, ...(push ? { push } : {}) }, req });
    return adminJson(req, { ok: true, outcome, ...(push ? { push } : {}) });
  } catch (error) {
    return jsonError(500, 'Could not do that', error);
  }
}
