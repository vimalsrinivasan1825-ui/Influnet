import {
  istDay, NUDGE_MESSAGES, nudgeMessage, nudgeText, nudgeWhen, pickNudge, turnOption,
  type NudgeDecision, type NudgeMode, type NudgePerson, type NudgeProject, type NudgeRules, type NudgeWords, type PickOptions,
} from '@influnet/core';
import { deliverEmail, emailsEnabled, type SkipReason } from '@/lib/email';
import { getExpoReceipts, EXPO_RECEIPT_BATCH } from '@/lib/expo-push';
import { vendorEnabled } from '@/lib/feature-flags';
import { notifyUser } from '@/lib/notify';
import { withProjectNow } from '@/lib/project-now';
import type { PushAttempt } from '@/lib/push-outcome';
import { serviceRoleClient } from '@/lib/service-client';
import { publicOrigin } from '@/lib/site';

/**
 * The reminder system (migration 285): facts from SQL, the choice from pickNudge(),
 * the sending here. The timer, the console's dry run and "send now" all go through
 * decide(), so what the team is shown is what is sent.
 */
const db = () => {
  const client = serviceRoleClient() as any;
  if (!client) throw new Error('Service role key is not configured');
  return client;
};
const must = <T>({ data, error }: { data: T; error: unknown }): T => {
  if (error) throw error;
  return data;
};
/** Nothing may be sent, only recorded: the same switch the broadcasts obey. */
export const recordOnly = () => (process.env.BROADCAST_DRY_RUN || '').trim() === 'true';

const DAY = 86_400_000;
const PROJECT = 'id, title, status, current_stage, flow_key, budget, advance_amount, due_date, deliverables, is_barter, owner_user_id, counterparty_user_id, stage_progress, owner_confirmed_complete, counterparty_confirmed_complete, cancel_requested_by, cancel_reason_category, cancellation_reason, updated_at';

export const NOT_SENT: Record<SkipReason, string> = {
  disabled: 'emails are switched off on this server',
  template_disabled: 'this kind of email is switched off',
  no_recipient: 'they have no email address',
  unverified: 'they never confirmed their email address',
  suppressed: 'emails to them came back or were marked as spam',
  opted_out: 'they turned these emails off',
  daily_cap: 'they already got enough emails today',
  monthly_cap: 'they already got enough emails this month',
  global_cap: 'Influnet reached its email limit for today',
  duplicate: 'they already got this email today',
  unknown_template: 'the email could not be built',
  send_failed: 'the email service refused it',
};

export async function reminderRules(): Promise<NudgeRules> {
  const sb = db();
  const endOfToday = new Date(Date.parse(`${istDay(Date.now())}T00:00:00+05:30`) + DAY).toISOString();
  const [s, kinds, emails, broadcasts] = await Promise.all([
    sb.from('nudge_settings').select('mode, email_mode, email_daily, email_gap_days, holdout_percent, share_percent, chosen, from_hour, until_hour, usual_hour, per_day').single().then(must),
    sb.from('nudge_kinds').select('key, mode, words').then(must),
    sb.from('nudge_log').select('id', { count: 'exact', head: true }).eq('channel', 'email').eq('day', istDay(Date.now())),
    sb.from('broadcasts').select('id', { count: 'exact', head: true }).eq('status', 'scheduled').overlaps('channels', ['push', 'email'])
      .gt('send_at', new Date().toISOString()).lt('send_at', endOfToday),
  ]);
  if (emails.error) throw emails.error;
  return {
    mode: s.mode, from_hour: s.from_hour, until_hour: s.until_hour, usual_hour: s.usual_hour, per_day: s.per_day,
    holdout_percent: s.holdout_percent, share_percent: s.share_percent, chosen: s.chosen, email_gap_days: s.email_gap_days,
    email_mode: emailsEnabled() ? s.email_mode : 'off',
    email_left: Math.max(0, s.email_daily - (emails.count ?? 0)),
    broadcast_later: (broadcasts.count ?? 0) > 0,
    messages: Object.fromEntries((kinds as { key: string; mode: NudgeMode; words: NudgeWords | null }[]).map((k) => [k.key, { mode: k.mode, words: k.words }])),
  };
}

type Facts = NudgePerson & { name: string | null; creator: boolean; projects: number[] };

/** Everyone who could get something, with "your turn" worked out from the project itself. */
async function people(args: { p_user?: string; p_everyone?: boolean; p_limit?: number }): Promise<Facts[]> {
  const sb = db();
  const rows = (must(await sb.rpc('notify_people', args)) ?? []) as Facts[];
  const ids = [...new Set(rows.flatMap((r) => r.projects))];
  if (!ids.length) return rows;

  const projects: any[] = [];
  for (let i = 0; i < ids.length; i += 200) {
    projects.push(...must(await sb.from('campaign_projects').select(PROJECT).in('id', ids.slice(i, i + 200))) as any[]);
  }
  const sides = [...new Set(projects.flatMap((p) => [p.owner_user_id, p.counterparty_user_id]).filter(Boolean))] as string[];
  const names = new Map<string, string>();
  for (let i = 0; i < sides.length; i += 200) {
    const some = sides.slice(i, i + 200);
    const [who, brands] = await Promise.all([
      sb.from('profiles').select('id, name').in('id', some).then(must),
      sb.from('business_profiles').select('user_id, company_name').in('user_id', some).then(must),
    ]);
    for (const p of who as any[]) if (p.name) names.set(p.id, p.name);
    for (const b of brands as any[]) if (b.company_name?.trim()) names.set(b.user_id, b.company_name.trim());
  }
  const now = new Map((await withProjectNow(sb, projects)).map((p) => [Number(p.id), p]));
  for (const r of rows) {
    const theirs = r.projects.flatMap((id) => {
      const p = now.get(Number(id));
      return p ? [{ ...p, partner: names.get((p.owner_user_id === r.id ? p.counterparty_user_id : p.owner_user_id) ?? '') ?? null } as NudgeProject] : [];
    });
    const turn = turnOption(theirs, r.id);
    if (turn) r.options.push(turn);
  }
  return rows;
}

/** Inzu's own switch (Admin, App cards & signup): off means no picture and no line with his name. */
const inzuOn = () => vendorEnabled('inzu');
/** The picture under a reminder. Android shows it large; an iPhone shows the text only. */
export function reminderPicture(reason: string): string | undefined {
  const pose = nudgeMessage(reason)?.pose;
  const origin = publicOrigin();
  return pose && inzuOn() && origin.startsWith('https://') ? `${origin}/inzu/${pose}.jpg` : undefined;
}
const wordsOf = (d: NudgeDecision, rules: NudgeRules) => (d.pick ? nudgeText(d.pick.reason, d.pick.variant, d.pick.detail, rules.messages[d.pick.reason]?.words, inzuOn()) : null);

export type OnPush = (sent: PushAttempt[] | null, nudgeId: number) => void;
export interface ReminderRun { sent: number; emailed: number; held: number; titles: string[] }

/** Choose and send. `userId` is one person, now, because someone on the team asked. */
export async function sendReminders(userId: string | null, limit = 200, onPush?: OnPush): Promise<ReminderRun> {
  const sb = db();
  const out: ReminderRun = { sent: 0, emailed: 0, held: 0, titles: [] };
  const rules = await reminderRules();
  const who = await people(userId ? { p_user: userId } : { p_limit: limit });
  if (!who.length) return out;

  const chosen = who.flatMap((p) => {
    const decision = pickNudge(p, rules, Date.now(), { byHand: Boolean(userId) });
    const text = wordsOf(decision, rules);
    if (!decision.pick || !text) return [];
    if (decision.pick.channel === 'email' && !decision.pick.held) rules.email_left -= 1;
    return [{ p, pick: decision.pick, text }];
  });
  const ours = must(await sb.rpc('notify_claim', {
    p_seen: userId ? [] : who.map((p) => p.id),
    p_rows: chosen.map(({ p, pick, text }) => ({ user_id: p.id, ...pick, title: text.title, news: Boolean(userId) })),
  })) as { id: number; user_id: string }[];
  out.held = chosen.filter((c) => c.pick.held).length;

  for (let i = 0; i < ours.length; i += 10) {
    await Promise.all(ours.slice(i, i + 10).map(async (row) => {
      const c = chosen.find((x) => x.p.id === row.user_id)!;
      if (await deliver(row.id, c.p.id, c.pick.reason, c.pick.channel, c.text, onPush)) {
        out.sent += 1;
        if (c.pick.channel === 'email') out.emailed += 1;
      }
      out.titles.push(c.text.title);
    }));
  }
  return out;
}

/** What became of a push, kept until Google or Apple answers (readReceipts). */
export async function notePush(id: number, attempts: PushAttempt[] | null, expected = true) {
  const tickets = (attempts ?? []).flatMap((a) => (a.ticket.status === 'ok' && a.ticket.id ? [a.ticket.id] : []));
  const patch = tickets.length ? { push_tickets: tickets }
    : expected ? { failed: attempts ? 'Their phone did not take it.' : 'Phone notifications were switched off or not working.' } : null;
  if (patch) await db().from('nudge_log').update(patch).eq('id', id);
}

/** True when it left us. What Google, Apple or the mail service said comes later. */
async function deliver(id: number, userId: string, reason: string, channel: string, text: { title: string; body: string; link: string }, onPush?: OnPush): Promise<boolean> {
  if (recordOnly()) return true;
  const note = async (patch: Record<string, unknown>) => { await db().from('nudge_log').update(patch).eq('id', id); };
  if (channel === 'email') {
    const res = await deliverEmail({
      userId, templateId: 'generic', categoryOverride: nudgeMessage(reason)?.email ?? 'marketing', dedupeKey: `nudge:${id}`,
      data: { ...text, ctaLabel: 'Open Influnet' },
    });
    if (!res.sent) await note({ failed: NOT_SENT[res.reason] });
    return res.sent;
  }
  let attempts: PushAttempt[] | null = [];
  await notifyUser({
    userId, type: 'nudge', ...text, inline: true, nudgeId: id, image: reminderPicture(reason),
    onPush: (sent) => { attempts = sent; onPush?.(sent, id); },
  });
  await notePush(id, attempts, channel === 'push');
  return true;
}

/** Ask Google and Apple, through Expo, about pushes sent 15 minutes to a day ago. */
export async function readReceipts(): Promise<number> {
  const sb = db();
  const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
  const rows = must(await sb.from('nudge_log').select('id, push_tickets').not('push_tickets', 'is', null)
    .lt('sent_at', ago(15 * 60_000)).gt('sent_at', ago(DAY)).order('id').limit(300)) as { id: number; push_tickets: string[] }[];
  const ids = rows.flatMap((r) => r.push_tickets).slice(0, EXPO_RECEIPT_BATCH);
  if (!ids.length || recordOnly()) return 0;
  const receipts = await getExpoReceipts(ids);
  let delivered = 0;
  await Promise.all(rows.map(async (r) => {
    const answers = r.push_tickets.map((t) => receipts[t]).filter(Boolean);
    const ok = answers.some((a) => a.status === 'ok');
    if (!ok && answers.length < r.push_tickets.length) return; // not answered yet: ask again
    if (ok) delivered += 1;
    await sb.from('nudge_log').update({
      push_tickets: null,
      ...(ok ? { delivered_at: new Date().toISOString() } : { failed: `Their phone did not take it (${answers[0]?.details?.error ?? 'no reason given'}).` }),
    }).eq('id', r.id);
  }));
  return delivered;
}

export interface PlannedReminder {
  user_id: string; name: string | null; creator: boolean; test: boolean; reach: string;
  /** null: nothing today, and `why` says so. */
  message: string | null; title: string | null; body: string | null; channel: string | null; held: boolean; why: string;
  /** The hours that are theirs. */
  when: string;
  waiting: string[];
}

/**
 * Who would get what, and why. Reads only: nothing is sent or written down.
 * `everyone`: as if the switches were already on, so they can be judged first.
 */
export async function planReminders({ asIf, anyHour }: { asIf: 'now' | 'everyone'; anyHour: boolean }): Promise<PlannedReminder[]> {
  const [rules, who] = await Promise.all([reminderRules(), people({ p_everyone: true, p_limit: 500 })]);
  if (asIf === 'everyone') {
    rules.mode = 'everyone';
    rules.email_mode = 'everyone';
    for (const m of NUDGE_MESSAGES) rules.messages[m.key] = { ...rules.messages[m.key], mode: 'everyone' };
  }
  const options: PickOptions = { anyHour };
  return who.map((p) => {
    const d = pickNudge(p, rules, Date.now(), options);
    const text = wordsOf(d, rules);
    if (d.pick?.channel === 'email' && !d.pick.held) rules.email_left -= 1;
    return {
      user_id: p.id, name: p.name, creator: p.creator, test: p.test, reach: p.reach,
      message: d.pick?.reason ?? null, title: text?.title ?? null, body: text?.body ?? null, channel: d.pick?.channel ?? null, held: d.pick?.held ?? false, why: d.why, when: nudgeWhen(p, rules),
      waiting: p.options.map((o) => o.reason),
    };
  });
}

/** One message to one test account, whatever its switch says. Null when it is not a test account. */
export async function sendTestReminder(userId: string, key: string, version: number, onPush: OnPush): Promise<string | null> {
  const sb = db();
  const m = nudgeMessage(key);
  const person = must(await sb.from('profiles').select('is_test_user').eq('id', userId).maybeSingle()) as { is_test_user: boolean } | null;
  if (!m || !person?.is_test_user) return null;
  const [rules, [p]] = await Promise.all([reminderRules(), people({ p_user: userId })]);
  // Their own real details when there are any, the example ones when not.
  const own = p?.options.find((o) => o.reason === key);
  const example = m.sample.name && p?.name ? { ...m.sample, name: p.name } : m.sample;
  const text = nudgeText(key, version, own?.detail ?? example, rules.messages[key]?.words, inzuOn())!;
  const [row] = must(await sb.rpc('notify_claim', {
    p_rows: [{ user_id: userId, reason: key, variant: version % 100, title: text.title, subject: own?.subject ?? null, detail: own?.detail ?? null, channel: 'push', held: false, news: true }],
  })) as { id: number }[];
  await deliver(row.id, userId, key, 'app', text, onPush);
  return text.title;
}
