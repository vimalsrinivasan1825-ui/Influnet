import { z } from 'zod';
import { nudgeMessage, nudgeWordsProblem } from '@influnet/core';
import { adminJson, jsonError, withAdmin } from '@/lib/api';
import { auditAdmin } from '@/lib/admin-audit';
import { byHand } from '@/lib/first-collab';
import { planReminders, sendTestReminder } from '@/lib/reminders';
import { originFromHeaders } from '@/lib/site';

/**
 * The reminder system (migration 285). The figures are the `reminders` insight report.
 *
 * GET    ?as=now|everyone&hour=any → { plan }: who would get what, and why. Sends nothing.
 *        as=everyone judges it as if every switch were on; hour=any ignores the clock.
 * PATCH  { mode?, email_mode?, share_percent?, chosen?, holdout_percent?, email_daily?, email_gap_days?, per_day? } → { ok }
 *        SUPER ADMIN ONLY, except { mode: 'off' }, the full stop: anyone who can manage
 *        this section may press it.
 *        { key, mode?, words? } → { ok }: one message. words: null brings back the built-in
 *        ones. Only a super admin can set a message to everyone.
 * POST   { action: 'test', user_id, key, version? } → { ok, title, push }: one message to
 *        one test account, now.
 */
const mode = z.enum(['off', 'test', 'everyone']);
const Settings = z
  .object({
    mode, email_mode: mode, share_percent: z.number().int().min(0).max(100), chosen: z.array(z.string().uuid()).max(200), holdout_percent: z.number().int().min(0).max(50), email_daily: z.number().int().min(0).max(1000),
    email_gap_days: z.number().int().min(1).max(30), per_day: z.number().int().min(1).max(2),
  })
  .partial().strict().refine((v) => Object.keys(v).length > 0, 'Nothing to change');
const line = z.tuple([z.string().trim().max(120), z.string().trim().max(300)]);
const Message = z.object({
  key: z.string().max(40), mode: mode.optional(),
  words: z.object({ one: z.array(line).max(8), many: z.array(line).max(8).optional() }).strict().nullable().optional(),
}).strict();
const Test = z.object({ action: z.literal('test'), user_id: z.string().uuid(), key: z.string().max(40), version: z.number().int().min(0).max(50).default(0) }).strict();

export const maxDuration = 60;

export async function GET(req: Request) {
  try {
    const auth = await withAdmin(req);
    if (!auth.ok) return auth.res;
    const q = new URL(req.url).searchParams;
    return adminJson(req, { plan: await planReminders({ asIf: q.get('as') === 'everyone' ? 'everyone' : 'now', anyHour: q.get('hour') === 'any' }) });
  } catch (error) {
    return jsonError(500, 'Could not work that out', error);
  }
}

export async function PATCH(req: Request) {
  try {
    const auth = await withAdmin(req);
    if (!auth.ok) return auth.res;
    const isSuper = auth.access.tier === 'super';
    const body = await req.json().catch(() => null);
    const stamp = { updated_by: auth.user.id, updated_at: new Date().toISOString() };

    if (body && typeof body === 'object' && 'key' in body) {
      const parsed = Message.safeParse(body);
      if (!parsed.success) return jsonError(400, parsed.error.issues[0]?.message ?? 'Validation failed');
      const { key, words } = parsed.data;
      if (!nudgeMessage(key)) return jsonError(404, 'This message does not exist');
      if (parsed.data.mode === undefined && words === undefined) return jsonError(400, 'Nothing to change');
      if (parsed.data.mode === 'everyone' && !isSuper) return jsonError(403, 'Only a super admin can send a message to everyone');
      const problem = words ? nudgeWordsProblem(key, words) : null;
      if (problem) return jsonError(400, problem);
      const { error } = await auth.supabase.from('nudge_kinds')
        .upsert({ key, ...(parsed.data.mode ? { mode: parsed.data.mode } : {}), ...(words !== undefined ? { words } : {}), ...stamp }, { onConflict: 'key' });
      if (error) return jsonError(500, 'Could not save that', error);
      await auditAdmin({ actorId: auth.user.id, actorEmail: auth.user.email, action: 'reminder_message_updated', targetId: key, targetType: 'reminder', metadata: parsed.data, req });
      return adminJson(req, { ok: true });
    }

    const parsed = Settings.safeParse(body);
    if (!parsed.success) return jsonError(400, parsed.error.issues[0]?.message ?? 'Validation failed');
    const s = parsed.data;
    const stop = s.mode === 'off' && Object.keys(s).length === 1;
    if (!isSuper && !stop) return jsonError(403, 'Only a super admin can change this');
    // The timer has to know where to call, and this server knows its own address.
    const { error } = await auth.supabase.from('nudge_settings').update({ base_url: originFromHeaders(req.headers), ...s, ...stamp }).eq('id', true);
    if (error) return jsonError(500, 'Could not save that', error);
    await auditAdmin({ actorId: auth.user.id, actorEmail: auth.user.email, action: 'reminder_settings_updated', targetType: 'reminder', metadata: s, req });
    return adminJson(req, { ok: true });
  } catch (error) {
    return jsonError(500, 'Could not save that', error);
  }
}

export async function POST(req: Request) {
  try {
    const auth = await withAdmin(req);
    if (!auth.ok) return auth.res;
    const parsed = Test.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return jsonError(400, parsed.error.issues[0]?.message ?? 'Validation failed');
    const { user_id, key, version } = parsed.data;
    if (!nudgeMessage(key)) return jsonError(404, 'This message does not exist');
    const sent = await byHand((onPush) => sendTestReminder(user_id, key, version, onPush));
    if (!sent) return jsonError(403, 'Only a test account can get a test');
    await auditAdmin({ actorId: auth.user.id, actorEmail: auth.user.email, action: 'reminder_test_sent', targetId: user_id, targetType: 'user', metadata: { key, version, title: sent.title, push: sent.push }, req });
    return adminJson(req, { ok: true, ...sent });
  } catch (error) {
    return jsonError(500, 'Could not send that', error);
  }
}
