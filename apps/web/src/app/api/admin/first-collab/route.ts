import { z } from 'zod';
import { indiaDay } from '@influnet/core';
import { adminJson, callerClient, jsonError, withAdmin } from '@/lib/api';
import { auditAdmin, type AdminAction } from '@/lib/admin-audit';
import { emailCollab, messageCollab, nudgeNow, remindCollab, startCollabFor } from '@/lib/first-collab';
import { originFromHeaders } from '@/lib/site';

/**
 * First collab and daily reminders (migration 224). The list itself is the
 * `first_collab` insight report.
 *
 * GET    ?user_id=                      → { rows }: one creator's path
 * PATCH  { collab_mode?, nudge_mode?, min_followers?, delay_minutes?, reward_months?,
 *          grace_days? }
 *                                       → { ok }. SUPER ADMIN ONLY: it decides who
 *                                         gets messages.
 * POST   { action, user_id, … }         → { ok, outcome?, push? }
 *   start        give one creator the collab now
 *   nudge        send one creator today's most urgent reminder now, or with
 *                about: 'collab' the one about their Influnet collab
 *                (`push` says whether their phone got it)
 *   message      { user_ids, body? } → { sent, failed: [{ user_id, why }] } in their
 *                Influnet Support chat, with a notification. Own words only for one
 *                creator; without them, each gets the letter for their step
 *   assign       { user_ids, to } give creators to a team member (null: to nobody)
 *   contact      { channel, result?, note?, call_back_on? } a call, a WhatsApp or
 *                Instagram message someone made, or a plain note
 *   email        { user_ids, title?, body? } → { sent, failed: [{ user_id, why }] }
 *                own words only for one creator; without them, each gets the
 *                letter for their step
 *   language     { language } what they speak, when they never told us
 *   help_done    they have been contacted
 *   reward_done  the free time was added to a paid plan by hand
 *   reset        test accounts only: start again from nothing
 */
const mode = z.enum(['off', 'test', 'everyone']);
const Settings = z
  .object({ collab_mode: mode, nudge_mode: mode, min_followers: z.number().int().min(0).max(100_000_000), delay_minutes: z.number().int().min(0).max(10_080),
    reward_months: z.number().int().min(1).max(24), grace_days: z.number().int().min(1).max(30) })
  .partial().strict()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to change');
const user_id = z.string().uuid();
const Action = z.discriminatedUnion('action', [
  z.object({ action: z.literal('start'), user_id }),
  z.object({ action: z.literal('nudge'), user_id, about: z.literal('collab').optional() }),
  z.object({ action: z.literal('assign'), user_ids: z.array(user_id).min(1).max(200), to: user_id.nullable() }),
  z.object({
    action: z.literal('contact'), user_id, channel: z.enum(['call', 'whatsapp', 'instagram', 'note']), result: z.string().max(20).optional(),
    note: z.string().trim().max(2000).optional(), call_back_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  }),
  z.object({
    action: z.literal('email'), user_ids: z.array(user_id).min(1).max(30),
    title: z.string().trim().min(3).max(120).regex(/^[^\r\n]+$/).optional(), body: z.string().trim().min(10).max(2000).optional(),
  }),
  z.object({ action: z.literal('language'), user_id, language: z.string().trim().min(1).max(40).nullable() }),
  z.object({ action: z.literal('message'), user_ids: z.array(user_id).min(1).max(50), body: z.string().trim().min(2).max(2000).optional() }),
  z.object({ action: z.literal('help_done'), user_id }),
  z.object({ action: z.literal('reward_done'), user_id }),
  z.object({ action: z.literal('reset'), user_id }),
]);
const AUDIT: Record<z.infer<typeof Action>['action'], AdminAction> = {
  start: 'first_collab_started', nudge: 'nudge_sent_now', message: 'first_collab_messaged',
  assign: 'first_collab_assigned', contact: 'first_collab_contacted', email: 'first_collab_emailed', language: 'first_collab_language_set',
  help_done: 'first_collab_help_done', reward_done: 'first_collab_reward_done', reset: 'first_collab_reset',
};

/** What can come of each way of reaching someone. A plain note has no result. */
const RESULTS: Record<string, string[]> = {
  call: ['connected', 'no_answer', 'busy', 'call_back', 'converted', 'not_interested', 'wrong_number'],
  whatsapp: ['sent', 'replied', 'not_interested'],
  instagram: ['sent', 'replied', 'not_interested'],
  note: [],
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
    let more: Record<string, unknown> = {};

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
      case 'assign': {
        const { data, error } = await sb.rpc('first_collab_assign', { p_users: b.user_ids, p_to: b.to, p_by: auth.user.id });
        if (error?.message.includes('not_on_team')) return jsonError(409, 'That person cannot open this section. Give them "First collab & nudges" at manage in Team & roles.');
        if (error) return jsonError(500, 'Could not save that', error);
        if (!data) return jsonError(404, 'These creators do not have the collab');
        more = { changed: data };
        break;
      }
      case 'contact': {
        if (b.channel === 'note' ? !b.note || b.result : !RESULTS[b.channel].includes(b.result ?? '')) {
          return jsonError(400, b.channel === 'note' ? 'Write the note first' : 'Say what came of it');
        }
        if (b.result === 'call_back' && !b.call_back_on) return jsonError(400, 'Pick the day to call back');
        if (b.call_back_on && (b.channel !== 'call' || b.call_back_on < indiaDay() || b.call_back_on > indiaDay(365))) return jsonError(400, 'Pick a day from today on');
        const { data, error } = await sb.rpc('first_collab_contacted', {
          p_user: b.user_id, p_by: auth.user.id, p_channel: b.channel, p_result: b.result ?? null, p_note: b.note || null, p_call_back: b.call_back_on ?? null,
        });
        if (error) return jsonError(500, 'Could not save that', error);
        if (!data) return jsonError(404, 'This creator does not have the collab');
        break;
      }
      case 'email': {
        if (!b.title !== !b.body) return jsonError(400, 'An email needs a subject and a message');
        if (b.title && b.user_ids.length > 1) return jsonError(400, 'Your own words can go to one creator at a time');
        const done = await emailCollab([...new Set(b.user_ids)], auth.user.id, b.title ? { title: b.title, body: b.body! } : undefined);
        if (!done.sent.length && b.user_ids.length === 1) return jsonError(409, `Not sent: ${done.failed[0].why}.`);
        more = { sent: done.sent.length, failed: done.failed };
        break;
      }
      case 'message': {
        if (b.body && b.user_ids.length > 1) return jsonError(400, 'Your own words can go to one creator at a time');
        const done = await messageCollab([...new Set(b.user_ids)], auth.user.id, b.body);
        if (!done.sent.length && b.user_ids.length === 1) return jsonError(409, `Not sent: ${done.failed[0].why}.`);
        more = { sent: done.sent.length, failed: done.failed };
        break;
      }
      case 'language': {
        const { error } = await sb.from('first_collab_followups').upsert({ user_id: b.user_id, language: b.language }, { onConflict: 'user_id' });
        if (error) return jsonError(500, 'Could not save that', error);
        break;
      }
      case 'help_done':
      case 'reward_done': {
        const { data, error } = b.action === 'help_done'
          ? await sb.from('first_collab_help').update({ status: 'done', handled_by: auth.user.id, handled_at: new Date().toISOString() }).eq('user_id', b.user_id).eq('status', 'open').select('id')
          : await sb.from('first_collabs').update({ reward_manual: false }).eq('user_id', b.user_id).eq('reward_manual', true).select('id');
        if (error) return jsonError(500, 'Could not save that', error);
        if (!data?.length) return jsonError(409, 'That was already done');
        if (b.action === 'help_done') {
          const { error: open } = await sb.from('first_collab_followups').update({ done_at: new Date().toISOString() }).eq('user_id', b.user_id).is('done_at', null);
          if (open) return jsonError(500, 'Could not save that', open);
        }
        break;
      }
      case 'reset': {
        const { data: person } = await sb.from('profiles').select('is_test_user').eq('id', b.user_id).maybeSingle();
        if (!person?.is_test_user) return jsonError(403, 'Only a test account can start again');
        for (const table of ['first_collab_events', 'first_collab_help', 'first_collab_followups', 'first_collab_contacts', 'nudge_log', 'first_collabs']) {
          const { error } = await sb.from(table).delete().eq('user_id', b.user_id);
          if (error) return jsonError(500, 'Could not reset that account', error);
        }
      }
    }
    await auditAdmin({ actorId: auth.user.id, actorEmail: auth.user.email, action: AUDIT[b.action], targetId: 'user_id' in b ? b.user_id : b.user_ids.length === 1 ? b.user_ids[0] : null, targetType: 'user', metadata: { ...b, outcome, ...(push ? { push } : {}), ...more }, req });
    return adminJson(req, { ok: true, outcome, ...(push ? { push } : {}), ...more });
  } catch (error) {
    return jsonError(500, 'Could not do that', error);
  }
}
