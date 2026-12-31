import {
  checkReel, collabLetter, collabQuestion, indiaDay, nudgeText, parseReelLink, rewardLength,
  type FirstCollab, type FirstCollabState, type FirstCollabTerms, type HelpTime, type HelpWay, type LaterReason, type ReelIdeaKey,
} from '@influnet/core';
import { serviceRoleClient } from '@/lib/service-client';
import { captureException } from '@/lib/observability';
import { fetchInstagramProfile, isInstagramProviderConfigured } from '@/lib/instagram';
import { checkLinkForFree } from '@/lib/instagram-link';
import { invalidateEntitlements } from '@/lib/entitlements';
import { notifyUser } from '@/lib/notify';
import { deliverEmail, type SkipReason } from '@/lib/email';
import { pushOutcome, type PushAttempt } from '@/lib/push-outcome';
import { cloudinaryCloudName } from '@/lib/storage/cloudinary';
import { logger } from '@/lib/logger';

/**
 * The first collab with Influnet, and the daily reminders (migration 224).
 *
 * Every table behind this is service-role only, so the user id passed in must be
 * the signed-in user's own, or one an admin route has already checked.
 *
 * Each step is one conditional UPDATE (`status` in the WHERE), so a double tap or
 * two phones cannot take the same step twice.
 */

const COLUMNS =
  'status, attempt, followers, goal_views, offered_at, seen_at, accepted_at, post_by, idea, post_on, reel_url, reel_checks, posted_at, count_until, views, proof_status, proof_views, proof_note, reward_until, reward_manual';
/** What the guided chat shows (collabChat in @influnet/core). */
const CHAT_KINDS = ['question', 'accept', 'later', 'plan', 'link', 'views', 'retry', 'help', 'result'];
const LINK = '/dashboard/first-collab';
const DAY = 86_400_000;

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
const dryRun = () => (process.env.BROADCAST_DRY_RUN || '').trim() === 'true';

async function settings(): Promise<FirstCollabTerms & { mode: string }> {
  return must(await db().from('first_collab_settings').select('mode, min_followers, post_days, count_days, reward_months, consolation_months, help_open').single());
}

async function record(userId: string, kind: string, detail: string | null = null) {
  const { error } = await db().from('first_collab_events').insert({ user_id: userId, kind, detail });
  // Losing one line of analytics must not lose the creator's step.
  if (error) captureException(error, { tags: { feature: 'first_collab', step: 'event' } });
}

export async function firstCollabState(userId: string): Promise<FirstCollabState> {
  const sb = db();
  const [terms, collab, trail, help, standing, person] = await Promise.all([
    settings(),
    sb.from('first_collabs').select(COLUMNS).eq('user_id', userId).maybeSingle().then(must),
    // The newest 80, then put back in order: an old chat must still show its end.
    sb.from('first_collab_events').select('kind, detail').eq('user_id', userId).in('kind', CHAT_KINDS).order('id', { ascending: false }).limit(80).then(must),
    sb.from('first_collab_help').select('way, created_at').eq('user_id', userId).eq('status', 'open').maybeSingle().then(must),
    sb.rpc('first_collab_standing', { p_user: userId }).then(must),
    sb.from('profiles').select('is_test_user').eq('id', userId).maybeSingle().then(must),
  ]);
  const { mode, ...rest } = terms;
  const at = standing?.[0];
  // One already running is always finished, whatever the switch says now.
  const enabled = !!collab || mode === 'everyone' || (mode === 'test' && !!person?.is_test_user);
  const locked = collab || !at ? null
    : !at.proven ? { reason: 'verify' as const, followers: null }
    : (at.followers ?? 0) < rest.min_followers ? { reason: 'followers' as const, followers: at.followers ?? null }
    : null;
  return {
    enabled,
    collab: (collab as FirstCollab | null) ?? null,
    locked: enabled ? locked : null,
    terms: rest,
    trail: [...(trail ?? [])].reverse(),
    help: help ?? null,
    handle: at?.handle_key ?? null,
  };
}

type OnPush = (sent: PushAttempt[] | null, nudgeId: number) => void;

/** Send news about their own collab now. Outside the one-a-day limit. */
async function news(userId: string, reason: string, title: string, body: string, onPush?: OnPush) {
  const row = must(await db().from('nudge_log').insert({ user_id: userId, reason, title, news: true }).select('id').single()) as { id: number };
  if (dryRun()) return;
  await notifyUser({ userId, type: 'nudge', title, body, link: LINK, nudgeId: row.id, inline: Boolean(onPush), onPush: onPush && ((sent) => onPush(sent, row.id)) });
}

export type StepResult = { ok: true } | { ok: false; status: number; error: string };
const fail = (status: number, error: string): StepResult => ({ ok: false, status, error });
const MOVED = fail(409, 'This has moved on. Pull down to refresh.');

async function change(userId: string, from: string[], patch: Record<string, unknown>): Promise<boolean> {
  const rows = must(await db().from('first_collabs').update(patch).eq('user_id', userId).in('status', from).select('id')) as unknown[];
  return rows.length > 0;
}

/** They looked at the request, or at the screen of the step they are on. */
export async function openCollab(userId: string, where: string): Promise<StepResult> {
  await db().from('first_collabs').update({ seen_at: new Date().toISOString() }).eq('user_id', userId).is('seen_at', null);
  await record(userId, 'open', where);
  return { ok: true };
}

export async function askQuestion(userId: string, key: string): Promise<StepResult> {
  if (!collabQuestion(key)) return fail(400, 'Unknown question');
  await record(userId, 'question', key);
  return { ok: true };
}

/** Not now. The reminders stop for a day, then carry on. */
export async function putOff(userId: string, reason: LaterReason | null): Promise<StepResult> {
  if (!(await change(userId, ['offered', 'accepted', 'planned', 'counting', 'missed'], { snooze_until: new Date(Date.now() + DAY).toISOString() }))) return MOVED;
  await record(userId, 'later', reason);
  return { ok: true };
}

export async function acceptCollab(userId: string): Promise<StepResult> {
  const { post_days } = await settings();
  const now = new Date().toISOString();
  if (!(await change(userId, ['offered'], { status: 'accepted', accepted_at: now, seen_at: now, step_at: now, snooze_until: null, post_by: indiaDay(post_days) }))) return MOVED;
  await record(userId, 'accept');
  return { ok: true };
}

export async function planReel(userId: string, idea: ReelIdeaKey, postOn: string): Promise<StepResult> {
  if (postOn < indiaDay() || postOn > indiaDay(60)) return fail(400, 'Pick a day from today on');
  if (!(await change(userId, ['accepted', 'planned'], { status: 'planned', idea, post_on: postOn, step_at: new Date().toISOString(), snooze_until: null }))) return MOVED;
  await record(userId, 'plan', `${idea} ${postOn}`);
  return { ok: true };
}

export async function sendReel(userId: string, link: string): Promise<StepResult> {
  const reel = parseReelLink(link);
  if (!reel) return fail(400, 'That is not an Instagram reel link. In Instagram, tap Share, then Copy link.');
  const { count_days } = await settings();
  const now = new Date();
  try {
    if (!(await change(userId, ['accepted', 'planned'], {
      status: 'counting', reel_url: reel.url, reel_code: reel.code, reel_checks: null, posted_at: now.toISOString(),
      count_until: new Date(now.getTime() + count_days * DAY).toISOString(), step_at: now.toISOString(), snooze_until: null,
      views: 0, proof_status: null, proof_url: null, proof_views: null, proof_note: null, proof_at: null,
    }))) return MOVED;
  } catch (error) {
    if ((error as { code?: string }).code === '23505') return fail(409, 'This reel was already sent for a collab. Use a new one.');
    throw error;
  }
  await record(userId, 'link', reel.url);
  return { ok: true };
}

/** A corrected link, while the first one is still counting. The clock keeps running. */
export async function replaceReel(userId: string, link: string): Promise<StepResult> {
  const reel = parseReelLink(link);
  if (!reel) return fail(400, 'That is not an Instagram reel link. In Instagram, tap Share, then Copy link.');
  try {
    if (!(await change(userId, ['counting'], { reel_url: reel.url, reel_code: reel.code, reel_checks: null }))) return MOVED;
  } catch (error) {
    if ((error as { code?: string }).code === '23505') return fail(409, 'This reel was already sent for a collab. Use a new one.');
    throw error;
  }
  await record(userId, 'link', reel.url);
  return { ok: true };
}

/**
 * Reads the reel from the creator's own recent posts and stores what it found.
 * Takes about 15 seconds and may find nothing (a hidden post, no lookup credit):
 * then every answer is "not known" and the team looks when the views come in.
 */
export async function readReel(userId: string): Promise<void> {
  const sb = db();
  try {
    const c = must(await sb.from('first_collabs').select('reel_code, accepted_at, handle_key').eq('user_id', userId).maybeSingle()) as { reel_code: string | null; accepted_at: string | null; handle_key: string | null } | null;
    if (!c?.reel_code) return;
    const handle = c.handle_key ?? ((must(await sb.rpc('first_collab_standing', { p_user: userId })) as { handle_key: string | null }[])?.[0]?.handle_key ?? null);
    let found: Parameters<typeof checkReel>[0] = null;
    if (handle && isInstagramProviderConfigured()) {
      const user = await fetchInstagramProfile(handle).catch((err) => {
        logger.warn('[first-collab] reel lookup failed', { err });
        return null;
      });
      void checkLinkForFree(userId, user, 'reel');
      const post = user?.recentPosts?.find((p) => p.shortcode === c.reel_code);
      if (post) found = { owner: user?.username ?? handle, caption: post.caption, takenAt: post.takenAt };
    }
    const checks = checkReel(found, { handle, acceptedAt: c.accepted_at }).map((k) =>
      // The lookup cuts captions at 200 characters, so a tag missing there may be further down.
      k.ok === false && (k.key === 'tag' || k.key === 'ad') && (found?.caption?.length ?? 0) >= 200 ? { ...k, ok: null } : k);
    await sb.from('first_collabs').update({ reel_checks: checks }).eq('user_id', userId).eq('reel_code', c.reel_code);
    const bad = checks.filter((k) => k.ok === false).map((k) => k.key);
    await record(userId, 'check', bad.length ? `fix ${bad.join(' ')}` : found ? 'good' : 'not found');
  } catch (error) {
    captureException(error, { tags: { feature: 'first_collab', step: 'reel' } });
  }
}

export async function sendViews(userId: string, url: string, views: number): Promise<StepResult> {
  const cloud = cloudinaryCloudName();
  if (!cloud || !url.startsWith(`https://res.cloudinary.com/${cloud}/`)) return fail(400, 'Please add the screenshot again');
  if (!(await change(userId, ['counting'], { proof_url: url, proof_views: views, proof_status: 'pending', proof_note: null, proof_at: new Date().toISOString() }))) return MOVED;
  await record(userId, 'views', String(views));
  return { ok: true };
}

/** The second try: back to picking an idea. Once. */
export async function tryAgain(userId: string): Promise<StepResult> {
  const { post_days } = await settings();
  const now = new Date().toISOString();
  const rows = must(await db().from('first_collabs').update({
    status: 'accepted', attempt: 2, accepted_at: now, step_at: now, snooze_until: null, post_by: indiaDay(post_days),
    idea: null, post_on: null, reel_url: null, reel_code: null, reel_checks: null, posted_at: null, count_until: null, views: 0,
    proof_url: null, proof_views: null, proof_status: null, proof_note: null, proof_at: null, finished_at: null,
  }).eq('user_id', userId).eq('status', 'missed').eq('attempt', 1).select('id')) as unknown[];
  if (!rows.length) return MOVED;
  await record(userId, 'retry');
  return { ok: true };
}

/** "Have your team contact me." In the app that is a support ticket the team answers. */
export async function askForHelp(
  userId: string,
  b: { way: HelpWay; phone?: string; best_time?: HelpTime; reason?: LaterReason; note?: string },
): Promise<StepResult> {
  const sb = db();
  // Older apps still show the button, so the switch is enforced here.
  if (!(await settings()).help_open) return fail(409, 'Our team is not taking requests right now. Tap a question in the chat to get an answer.');
  const open = must(await sb.from('first_collab_help').select('id, ticket_id').eq('user_id', userId).eq('status', 'open').maybeSingle()) as { id: number; ticket_id: string | null } | null;
  let ticket = open?.ticket_id ?? null;
  if (b.way === 'app' && !ticket) {
    const t = must(await sb.from('support_tickets').insert({ user_id: userId, subject: 'My collab with Influnet', category: 'other', context: { route: 'first-collab' } }).select('id').single()) as { id: string };
    ticket = t.id;
    must(await sb.from('ticket_messages').insert({ ticket_id: ticket, author_id: userId, from_admin: false, body: b.note?.trim() || 'Please contact me here about my collab with Influnet.' }));
  }
  const row = { way: b.way, phone: b.way === 'call' ? b.phone : null, best_time: b.way === 'call' ? (b.best_time ?? null) : null, reason: b.reason ?? null, note: b.note?.trim() || null, ticket_id: ticket };
  must(open
    ? await sb.from('first_collab_help').update(row).eq('id', open.id)
    : await sb.from('first_collab_help').insert({ user_id: userId, ...row }));
  // Whoever had them before has something to do again.
  must(await sb.from('first_collab_followups').update({ done_at: null }).eq('user_id', userId));
  await record(userId, 'help', b.way);
  return { ok: true };
}

// ── The team's side ──────────────────────────────────────────────────────────

/** The team has read the screenshot. Null when none was waiting. */
export async function reviewViews(userId: string, ok: boolean, views: number | null, note: string | null): Promise<string | null> {
  const out = must(await db().rpc('first_collab_review', { p_user: userId, p_ok: ok, p_views: views, p_note: note })) as { outcome: string; views?: number; goal?: number; reward_until?: string | null } | null;
  if (!out) return null;
  await record(userId, 'result', out.outcome);
  const terms = await settings();
  const v = (out.views ?? 0).toLocaleString('en-IN');
  if (out.outcome === 'won' || out.outcome === 'missed') invalidateEntitlements(userId);
  if (out.outcome === 'won') await news(userId, 'result_won', `You did it. Pro is yours for ${rewardLength(terms.reward_months)}`, `${v} views on your first Influnet collab.`);
  else if (out.outcome === 'missed') {
    await news(userId, 'result_missed', out.reward_until ? `Here is ${rewardLength(terms.consolation_months)} of Pro` : 'Your reel has finished counting',
      `${v} views on your reel. Open Influnet to see what comes next.`);
  } else if (out.outcome === 'counting') {
    const left = Math.max(0, (out.goal ?? 0) - (out.views ?? 0)).toLocaleString('en-IN');
    await news(userId, 'views_updated', `Only ${left} views to go`, `Your reel is at ${v}. Send a new screenshot when it grows.`);
  } else await news(userId, 'views_rejected', 'We need another screenshot', note || 'We could not read the views on the last one.');
  return out.outcome;
}

export async function startCollabFor(userId: string): Promise<SentByHand | null> {
  if (!(must(await db().rpc('first_collab_start', { p_user: userId })) as boolean)) return null;
  return byHand((onPush) => sendOffer(userId, 0, onPush).then(() => OFFER));
}

/** What an admin sent, and whether a phone took it. */
export interface SentByHand { title: string; push: string }

async function byHand(send: (onPush: OnPush) => Promise<string | null>): Promise<SentByHand | null> {
  let sent: PushAttempt[] | null = null;
  let nudgeId: number | null = null;
  const title = await send((s, id) => { sent = s; nudgeId = id; });
  if (!title) return null;
  if (dryRun()) return { title, push: 'Nothing was sent: this server only records messages.' };
  const push = await pushOutcome(sent);
  // Kept with the message, for the creator's history. The message itself has gone.
  if (nudgeId) {
    const { error } = await db().from('nudge_log').update({ push }).eq('id', nudgeId);
    if (error) captureException(error, { tags: { feature: 'first_collab', step: 'push_outcome' } });
  }
  return { title, push };
}

const OFFER = 'Influnet wants to collab with you';

async function sendOffer(userId: string, followers = 0, onPush?: OnPush) {
  await news(userId, 'collab_offer', OFFER,
    followers ? `You have ${followers.toLocaleString('en-IN')} followers and your first request is here.` : 'Your first request is here.', onPush);
}

/** Today's reminder for one person, now. Null when there is nothing to say to them. */
export function nudgeNow(userId: string): Promise<SentByHand | null> {
  return byHand(async (onPush) => (await sendNudges(userId, 1, onPush)).titles[0] ?? null);
}

/** The reminder about their Influnet collab, even when something else is more urgent. */
export function remindCollab(userId: string): Promise<SentByHand | null> {
  return byHand(async (onPush) => {
    const sb = db();
    const c = must(await sb.from('first_collabs').select(COLUMNS).eq('user_id', userId).maybeSingle()) as FirstCollab | null;
    if (!c || c.status === 'won' || c.status === 'missed') return null;
    const today = indiaDay();
    const step = c.status === 'planned' ? (c.post_on === today ? 'today' : c.post_on! > today ? 'tomorrow' : 'late')
      : c.status === 'counting' && Date.parse(c.count_until!) <= Date.now() ? 'final' : c.status;
    const reason = `collab_${step}`;
    const { count } = await sb.from('nudge_log').select('id', { count: 'exact', head: true }).eq('user_id', userId).eq('reason', reason);
    const t = nudgeText(reason, count ?? 0, {
      goal: c.goal_views, followers: c.followers, idea: c.idea, views: c.views,
      days_left: c.count_until ? Math.max(0, Math.ceil((Date.parse(c.count_until) - Date.now()) / DAY)) : 0,
    });
    // "Tomorrow is reel day" would be untrue for a day further off.
    const title = step === 'tomorrow' && c.post_on !== indiaDay(1) ? 'Your reel day is coming up' : t!.title;
    await news(userId, reason, title, t!.body, onPush);
    return title;
  });
}

const NOT_SENT: Record<SkipReason, string> = {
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

/**
 * Email creators about their collab, each about the step they are on, or with the
 * words a team member wrote. One a day each; opt-outs and limits hold as always.
 */
export async function emailCollab(userIds: string[], by: string, words?: { title: string; body: string }): Promise<{ sent: string[]; failed: { user_id: string; why: string }[] }> {
  const sb = db();
  const terms = await settings();
  const rows = must(await sb.from('first_collabs').select(`user_id, ${COLUMNS}, profiles!inner(name)`).in('user_id', userIds)) as (FirstCollab & { user_id: string; profiles: { name: string | null } })[];
  const out = { sent: [] as string[], failed: [] as { user_id: string; why: string }[] };
  for (const id of userIds) {
    const c = rows.find((r) => r.user_id === id);
    const letter = c && (words ?? collabLetter(c, terms, c.profiles?.name));
    if (!letter) {
      out.failed.push({ user_id: id, why: c ? 'their collab is finished' : 'they do not have the collab' });
      continue;
    }
    if (dryRun()) {
      out.failed.push({ user_id: id, why: 'this server only records messages' });
      continue;
    }
    const res = await deliverEmail({
      userId: id, templateId: 'generic', categoryOverride: 'collab', dedupeKey: `first-collab:${id}:${indiaDay()}`,
      data: { ...letter, link: LINK, ctaLabel: 'Open your collab' },
    });
    if (!res.sent) {
      out.failed.push({ user_id: id, why: NOT_SENT[res.reason] });
      continue;
    }
    out.sent.push(id);
    // The email has gone: failing to write it down must not read as "not sent".
    const { error } = await sb.rpc('first_collab_contacted', { p_user: id, p_by: by, p_channel: 'email', p_result: 'sent', p_note: letter.title });
    if (error) captureException(error, { tags: { feature: 'first_collab', step: 'email' } });
  }
  return out;
}

async function sendNudges(userId: string | null, limit: number, onPush?: OnPush): Promise<{ sent: number; titles: string[] }> {
  const sb = db();
  const rows = must(await sb.rpc('nudge_claim', { p_limit: limit, p_user: userId })) as { id: number; user_id: string; reason: string; variant: number; detail: Record<string, unknown> | null }[];
  const titles: string[] = [];
  for (let i = 0; i < rows.length; i += 10) {
    await Promise.all(rows.slice(i, i + 10).map(async (r) => {
      const t = nudgeText(r.reason, r.variant, r.detail);
      if (!t) return;
      await sb.from('nudge_log').update({ title: t.title }).eq('id', r.id);
      if (!dryRun()) await notifyUser({ userId: r.user_id, type: 'nudge', ...t, inline: true, nudgeId: r.id, onPush: onPush && ((sent) => onPush(sent, r.id)) });
      titles.push(t.title);
    }));
  }
  return { sent: titles.length, titles };
}

/** One run of the timer: new offers first, then today's reminders. */
export async function engage(): Promise<Record<string, number>> {
  const sb = db();
  const result: Record<string, number> = { returned: 0, offers: 0, nudges: 0, failed: 0 };
  const step = async (name: string, work: () => Promise<number>) => {
    try {
      result[name] = await work();
    } catch (error) {
      result.failed += 1;
      captureException(error, { tags: { feature: 'engage', step: name } });
    }
  };
  await step('returned', async () => must(await sb.rpc('nudge_mark_returns')) as number);
  await step('offers', async () => {
    const offers = must(await sb.rpc('first_collab_claim_offers', { p_limit: 100 })) as { user_id: string; followers: number; opted_out: boolean }[];
    // Someone who turned reminders off still finds the request in the app.
    for (const o of offers) if (!o.opted_out) await sendOffer(o.user_id, Number(o.followers));
    return offers.length;
  });
  await step('nudges', async () => (await sendNudges(null, 200)).sent);
  await sb.from('nudge_settings').update({ last_run_at: new Date().toISOString(), last_result: result }).eq('id', true);
  return result;
}

/** The timer's own token (made in the database), so no secret has to be set up by hand. */
export async function engageAuthorized(req: Request): Promise<boolean> {
  const given = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (given.length < 32) return false;
  const admin = db();
  const { data } = await admin.from('nudge_settings').select('token').maybeSingle();
  return !!data?.token && sameSecret(given, data.token);
}

function sameSecret(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}
