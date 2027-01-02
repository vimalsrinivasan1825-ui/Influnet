import {
  checkReel, collabLetter, collabQuestion, collabSay, dayLabel, indiaDate, indiaDay, nudgeText, parseReelLink, REEL_CHECK_TEXT, reelNeeds,
  type FirstCollab, type FirstCollabState, type FirstCollabTerms, type LaterReason, type ReelCheck, type ReelIdeaKey,
} from '@influnet/core';
import { serviceRoleClient } from '@/lib/service-client';
import { captureException } from '@/lib/observability';
import { fetchInstagramProfile, isInstagramProviderConfigured } from '@/lib/instagram';
import { checkLinkForFree } from '@/lib/instagram-link';
import { invalidateEntitlements } from '@/lib/entitlements';
import { notifyUser } from '@/lib/notify';
import { deliverEmail } from '@/lib/email';
import { pushOutcome, type PushAttempt } from '@/lib/push-outcome';
import { readAlertReceipts } from '@/lib/alert-pushes';
import { NOT_SENT, notePush, reminderPicture, readReceipts, recordOnly, sendReminders, type OnPush } from '@/lib/reminders';
import { cloudinaryCloudName } from '@/lib/storage/cloudinary';
import { collabExtras } from '@/lib/collab-copy';
import { instagramAnswers, lookAtReel, type ReelLook } from '@/lib/reel-lookup';
import { writeAsTeam } from '@/lib/support-chat';
import { logger } from '@/lib/logger';

/**
 * The first collab with Influnet, and the daily reminders (migration 224).
 *
 * Every table behind this is service-role only, so the user id passed in must be
 * the signed-in user's own, or one an admin route has already checked.
 *
 * Each step is one conditional UPDATE (`status` in the WHERE), so a double tap or
 * two phones cannot take the same step twice.
 *
 * Nobody on the team is needed (migration 300). The reel is read when its link comes in,
 * Pro starts when it is right, and the timer looks every day that it is still up.
 * first_collab_reel_seen() decides what each look means, tellAboutReel() says it.
 */

const COLUMNS =
  'status, attempt, followers, goal_views, offered_at, seen_at, accepted_at, post_by, idea, post_on, reel_url, reel_checks, posted_at, count_until, views, proof_status, proof_views, proof_note, reward_until, reward_manual, reel_state, reel_due_at, goal_reached_at';
/** What the guided chat shows (collabChat in @influnet/core). */
const CHAT_KINDS = ['question', 'accept', 'later', 'plan', 'link', 'views', 'retry', 'help', 'result', 'reel'];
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

async function settings(): Promise<FirstCollabTerms & { mode: string }> {
  return must(await db().from('first_collab_settings').select('mode, min_followers, post_days, count_days, reward_months, consolation_months, grace_days').single());
}

/** The rules and the price the console's preview fills the words in with. */
export async function collabTerms(): Promise<FirstCollabTerms> {
  const [{ mode: _mode, ...rules }, { pro_price }] = await Promise.all([settings(), collabExtras()]);
  return { ...rules, help_open: false, pro_price };
}

async function record(userId: string, kind: string, detail: string | null = null) {
  const { error } = await db().from('first_collab_events').insert({ user_id: userId, kind, detail });
  // Losing one line of analytics must not lose the creator's step.
  if (error) captureException(error, { tags: { feature: 'first_collab', step: 'event' } });
}

export async function firstCollabState(userId: string): Promise<FirstCollabState> {
  const sb = db();
  const [terms, extras, collab, trail, help, standing, person] = await Promise.all([
    settings(),
    collabExtras(),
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
    terms: { ...rest, help_open: false, ...extras },
    trail: [...(trail ?? [])].reverse(),
    help: help ?? null,
    handle: at?.handle_key ?? null,
  };
}

/** News has the picture of the reminder it is closest to. */
const PICTURE: Record<string, string> = {
  collab_offer: 'collab_offered', result_won: 'said_yes', reel_back: 'said_yes', reel_fix: 'collab_counting', reel_not_found: 'collab_counting', reel_missing: 'collab_counting', reel_ended: 'collab_late',
};

/** Send news about their own collab now. Outside the one-a-day limit. */
async function news(userId: string, reason: string, title: string, body: string, onPush?: OnPush) {
  const row = must(await db().from('nudge_log').insert({ user_id: userId, reason, title, news: true }).select('id').single()) as { id: number };
  if (recordOnly()) return;
  await notifyUser({
    userId, type: 'nudge', title, body, link: LINK, nudgeId: row.id, inline: Boolean(onPush), image: reminderPicture(PICTURE[reason] ?? reason),
    onPush: async (sent) => {
      // Before the caller hears of it: it asks Expo itself and may write its own answer.
      await notePush(row.id, sent, Boolean(sent?.length)).catch((err) => captureException(err, { tags: { feature: 'first_collab', step: 'push' } }));
      onPush?.(sent, row.id);
    },
  });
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

/** What belongs to one reel, and goes when another one takes its place. */
const NO_REEL = {
  reel_url: null, reel_code: null, reel_checks: null, reel_state: null, reel_seen_at: null, reel_missing_since: null, reel_misses: 0, reel_check_at: null,
  posted_at: null, count_until: null, views: 0, goal_reached_at: null, proof_url: null, proof_views: null, proof_status: null, proof_note: null, proof_at: null,
};
const NOT_A_REEL = 'That is not an Instagram reel link. In Instagram, tap Share, then Copy link.';

/**
 * Their link, or another one in its place: while the first is still being read, or when
 * the one they have Pro for is gone. Then the days they were given to put it back go on.
 */
export async function sendReel(userId: string, link: string, replace = false): Promise<StepResult> {
  const reel = parseReelLink(link);
  if (!reel) return fail(400, NOT_A_REEL);
  const now = new Date();
  const swap = db().from('first_collabs').update({
    ...NO_REEL, status: 'counting', reel_url: reel.url, reel_code: reel.code, posted_at: now.toISOString(), step_at: now.toISOString(), snooze_until: null,
    // It is read right away. If that fails, the timer does it.
    reel_check_at: new Date(now.getTime() + 10 * 60_000).toISOString(),
  }).eq('user_id', userId);
  const { data, error } = await (replace ? swap.or('status.eq.counting,and(status.eq.won,reel_state.eq.missing)') : swap.in('status', ['accepted', 'planned'])).select('id');
  if (error?.code === '23505') return fail(409, 'This reel was already sent for a collab. Use a new one.');
  if (error) throw error;
  if (!data.length) return MOVED;
  await record(userId, 'link', reel.url);
  return { ok: true };
}

/** With the paid lookup, for a reel the free one does not show. Only among their newest posts. */
async function findAmongPosts(userId: string, code: string, handle: string): Promise<Extract<ReelLook, { state: 'up' }> | null> {
  if (!isInstagramProviderConfigured()) return null;
  const user = await fetchInstagramProfile(handle).catch((err) => {
    logger.warn('[first-collab] reel lookup failed', { err });
    return null;
  });
  void checkLinkForFree(userId, user, 'reel');
  const post = user?.recentPosts?.find((p) => p.shortcode === code);
  return post ? { state: 'up', owner: user?.username ?? handle, caption: post.caption, takenAt: post.takenAt } : null;
}

const handleOf = async (userId: string) => (must(await db().rpc('first_collab_standing', { p_user: userId })) as { handle_key: string | null }[])?.[0]?.handle_key ?? null;

type DueReel = { user_id: string; reel_code: string; status: string; accepted_at: string | null; handle_key: string | null };

/** Hands a sure answer to the database, and tells the creator what came of it. */
async function saveLook(c: DueReel, handle: string | null, look: Exclude<ReelLook, { state: 'unknown' }>, free: boolean): Promise<string | null> {
  const checks = look.state === 'up' ? checkReel(look, { handle, acceptedAt: c.accepted_at }).map((k) =>
    // The paid lookup cuts captions at 200 characters, so a tag missing there may be further down.
    !free && k.ok === false && (k.key === 'tag' || k.key === 'ad') && (look.caption?.length ?? 0) >= 200 ? { ...k, ok: null } : k) : null;
  const outcome = must(await db().rpc('first_collab_reel_seen', { p_user: c.user_id, p_code: c.reel_code, p_found: look.state === 'up', p_checks: checks, p_free: free })) as string | null;
  if (outcome) await tellAboutReel(c.user_id, outcome, checks);
  return outcome;
}

/**
 * Reads the reel now: after they sent the link, or when they tap "check again".
 * Nothing found right after sending is not held against them, the timer looks again.
 */
export async function readReel(userId: string, pressed = false): Promise<void> {
  try {
    const c = must(await db().from('first_collabs').select('user_id, reel_code, status, accepted_at, handle_key').eq('user_id', userId).maybeSingle()) as DueReel | null;
    if (!c?.reel_code) return;
    const handle = c.handle_key ?? (await handleOf(userId));
    const look = await lookAtReel(c.reel_code);
    if (look.state === 'up') return void (await saveLook(c, handle, look, true));
    const found = handle ? await findAmongPosts(userId, c.reel_code, handle) : null;
    if (found) return void (await saveLook(c, handle, found, false));
    if (look.state === 'gone' && pressed && c.status === 'counting' && (await instagramAnswers())) await saveLook(c, handle, look, true);
  } catch (error) {
    captureException(error, { tags: { feature: 'first_collab', step: 'reel' } });
  }
}

/** The timer's part: every reel that is due, one after the other. */
async function checkReels(): Promise<Record<string, number>> {
  const due = must(await db().rpc('first_collab_claim_reels', { p_limit: 20 })) as DueReel[];
  const seen: [DueReel, ReelLook][] = [];
  for (const c of due) seen.push([c, await lookAtReel(c.reel_code)]);
  const gone = seen.filter(([, l]) => l.state === 'gone');
  const mine = seen.filter(([c]) => c.status === 'won');
  const mineGone = mine.filter(([, l]) => l.state === 'gone').length;
  // Most of them gone at once is Instagram changing something, not creators deleting reels.
  const believe = gone.length > 0 && !(mine.length >= 5 && mineGone > mine.length / 2) && (await instagramAnswers());
  const out = { reels: due.length, reels_up: 0, reels_gone: 0, reels_unsure: 0 };
  for (const [c, look] of seen) {
    if (look.state === 'unknown' || (look.state === 'gone' && !believe)) {
      out.reels_unsure += 1;
      continue;
    }
    out[look.state === 'up' ? 'reels_up' : 'reels_gone'] += 1;
    try {
      const handle = c.handle_key ?? (await handleOf(c.user_id));
      await saveLook(c, handle, look, true);
    } catch (error) {
      captureException(error, { tags: { feature: 'first_collab', step: 'reels' } });
    }
  }
  if (out.reels_unsure && out.reels_unsure === due.length) logger.warn('[first-collab] Instagram did not answer about any reel', { due: due.length });
  return out;
}

/** What a look at the reel came to, in the chat, on their phone, and by email when Pro is at stake. */
async function tellAboutReel(userId: string, outcome: string, checks: ReelCheck[] | null): Promise<void> {
  const terms = await settings();
  const c = must(await db().from('first_collabs').select(COLUMNS).eq('user_id', userId).maybeSingle()) as FirstCollab | null;
  if (!c) return;
  const until = c.reward_until ? `${dayLabel(indiaDate(c.reward_until))} ${indiaDate(c.reward_until).slice(0, 4)}` : null;
  const keep = 'Keep your reel up: we check every day, and if it is removed, your free Pro ends.';
  if (outcome !== 'fix' && outcome !== 'not_found' && outcome !== 'warn') invalidateEntitlements(userId);
  switch (outcome) {
    case 'given':
    case 'given_by_hand':
      await record(userId, 'result', 'won');
      return news(userId, 'result_won', 'Pro is yours', outcome === 'given_by_hand' ? `We are adding your free time to the plan you pay for. ${keep}` : `Free until ${until}. ${keep}`);
    case 'back':
      await record(userId, 'reel', 'back');
      return news(userId, 'reel_back', 'Your reel is back', until ? `Thank you. Pro is free until ${until}.` : 'Thank you for putting it back.');
    case 'fix': {
      await record(userId, 'reel', 'fix');
      const bad = checks?.find((k) => k.ok === false);
      return news(userId, 'reel_fix', 'One more thing to fix', `${bad ? `${REEL_CHECK_TEXT[bad.key].bad}. ` : ''}Fix it and Pro is yours.`);
    }
    case 'not_found':
      return news(userId, 'reel_not_found', 'We cannot see your reel', collabSay(terms, 'lost_sub', c));
    case 'warn':
    case 'ended': {
      await record(userId, 'reel', outcome);
      const person = must(await db().from('profiles').select('name').eq('id', userId).maybeSingle()) as { name: string | null } | null;
      const letter = collabLetter(c, terms, person?.name);
      await (outcome === 'warn' ? news(userId, 'reel_missing', 'Your Influnet reel is missing', collabSay(terms, 'gone_sub', c))
        : news(userId, 'reel_ended', 'Your free Pro has ended', 'Your Influnet reel was taken down. Put it back and Pro returns.'));
      // Not everyone has notifications on, and this one costs them something.
      if (letter && !recordOnly()) {
        await deliverEmail({
          userId, templateId: 'generic', categoryOverride: 'collab', dedupeKey: `first-collab-reel:${outcome}:${userId}:${indiaDay()}`,
          data: { ...letter, link: LINK, ctaLabel: 'Open your collab' },
        });
      }
    }
  }
}

/** The view goal is a challenge: what they send is saved as it is, and nobody checks it. */
export async function sendViews(userId: string, url: string, views: number): Promise<StepResult> {
  const cloud = cloudinaryCloudName();
  if (!cloud || !url.startsWith(`https://res.cloudinary.com/${cloud}/`)) return fail(400, 'Please add the screenshot again');
  const now = new Date().toISOString();
  if (!(await change(userId, ['counting', 'won'], { views, proof_url: url, proof_views: views, proof_status: 'approved', proof_note: null, proof_at: now }))) return MOVED;
  await record(userId, 'views', String(views));
  const first = must(await db().from('first_collabs').update({ goal_reached_at: now }).eq('user_id', userId).is('goal_reached_at', null).lte('goal_views', views).select('id')) as unknown[];
  if (first.length) await record(userId, 'reel', 'goal');
  return { ok: true };
}

/** A new reel after the first one was taken down. Once. What was taken of Pro comes back with it. */
export async function tryAgain(userId: string): Promise<StepResult> {
  const { post_days } = await settings();
  const now = new Date().toISOString();
  const rows = must(await db().from('first_collabs').update({
    ...NO_REEL, status: 'accepted', attempt: 2, accepted_at: now, step_at: now, snooze_until: null, post_by: indiaDay(post_days), idea: null, post_on: null, finished_at: null,
  }).eq('user_id', userId).eq('status', 'missed').eq('attempt', 1).select('id')) as unknown[];
  if (!rows.length) return MOVED;
  await record(userId, 'retry');
  return { ok: true };
}

/** Apps from before 2026-12-31 may still have the form open. Creators write to Support now. */
export const askForHelp = (): StepResult => fail(409, 'Please write to Influnet Support. You find it in Messages.');

// ── The team's side ──────────────────────────────────────────────────────────

export async function startCollabFor(userId: string): Promise<SentByHand | null> {
  if (!(must(await db().rpc('first_collab_start', { p_user: userId })) as boolean)) return null;
  return byHand((onPush) => sendOffer(userId, 0, onPush).then(() => OFFER));
}

/** What an admin sent, and whether a phone took it. */
export interface SentByHand { title: string; push: string }

export async function byHand(send: (onPush: OnPush) => Promise<string | null>): Promise<SentByHand | null> {
  let sent: PushAttempt[] | null = null;
  let nudgeId: number | null = null;
  const title = await send((s, id) => { sent = s; nudgeId = id; });
  if (!title) return null;
  if (recordOnly()) return { title, push: 'Nothing was sent: this server only records messages.' };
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
  return byHand(async (onPush) => (await sendReminders(userId, 1, onPush)).titles[0] ?? null);
}

/** The reminder about their Influnet collab, even when something else is more urgent. */
export function remindCollab(userId: string): Promise<SentByHand | null> {
  return byHand(async (onPush) => {
    const sb = db();
    const c = must(await sb.from('first_collabs').select(COLUMNS).eq('user_id', userId).maybeSingle()) as FirstCollab | null;
    const need = c && reelNeeds(c);
    if (!c || c.status === 'won' || need === 'removed' || need === 'reading') return null;
    const today = indiaDay();
    const step = c.status === 'planned' ? (c.post_on === today ? 'today' : c.post_on! > today ? 'tomorrow' : 'late') : c.status;
    const reason = `collab_${step}`;
    const { count } = await sb.from('nudge_log').select('id', { count: 'exact', head: true }).eq('user_id', userId).eq('reason', reason);
    const t = nudgeText(reason, count ?? 0, {
      months: (await settings()).reward_months, followers: c.followers, idea: c.idea,
    });
    // "Tomorrow is reel day" would be untrue for a day further off.
    const title = step === 'tomorrow' && c.post_on !== indiaDay(1) ? 'Your reel day is coming up' : t!.title;
    await news(userId, reason, title, t!.body, onPush);
    return title;
  });
}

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
    if (recordOnly()) {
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

/**
 * Write to creators in the app, in their Influnet Support chat: the letter for the step
 * each is on, or the words a team member wrote. Their phone gets a notification, an email
 * goes out with it, and an answer arrives in Support. It also closes "please contact me".
 */
export async function messageCollab(userIds: string[], by: string, words?: string): Promise<{ sent: string[]; failed: { user_id: string; why: string }[] }> {
  const sb = db();
  const terms = await settings();
  const rows = must(await sb.from('first_collabs').select(`user_id, ${COLUMNS}, profiles!inner(name)`).in('user_id', userIds)) as (FirstCollab & { user_id: string; profiles: { name: string | null } })[];
  const out = { sent: [] as string[], failed: [] as { user_id: string; why: string }[] };
  for (const id of userIds) {
    const c = rows.find((r) => r.user_id === id);
    const text = c && (words ?? collabLetter(c, terms, c.profiles?.name)?.body);
    if (!text) {
      out.failed.push({ user_id: id, why: c ? 'there is nothing to ask of them right now' : 'they do not have the collab' });
      continue;
    }
    try {
      await writeAsTeam(sb, id, { message: text, subject: HELP_SUBJECT, by, answers: !!words });
      out.sent.push(id);
    } catch (error) {
      captureException(error, { tags: { feature: 'first_collab', step: 'message' } });
      out.failed.push({ user_id: id, why: 'it could not be saved' });
      continue;
    }
    const { error } = await sb.rpc('first_collab_contacted', { p_user: id, p_by: by, p_channel: 'app', p_result: 'sent', p_note: text.slice(0, 2000) });
    if (error) captureException(error, { tags: { feature: 'first_collab', step: 'message' } });
  }
  return out;
}

const HELP_SUBJECT = 'Your collab with Influnet';

/**
 * Those who asked for a call while the app still offered one. Nobody calls, so they are
 * told how to get help, once. Skipped when the team has answered them, or is about to.
 */
async function answerOldHelp(): Promise<number> {
  const sb = db();
  const asked = must(await sb.rpc('first_collab_claim_help', { p_limit: 20 })) as { id: number; user_id: string; answered: boolean }[];
  const { reward_months } = await settings();
  let sent = 0;
  for (const h of asked) {
    if (h.answered) continue;
    try {
      const person = must(await sb.from('profiles').select('name').eq('id', h.user_id).maybeSingle()) as { name: string | null } | null;
      const message = `Hi ${person?.name?.trim().split(/\s+/)[0] || 'there'}, you asked our team to contact you about your collab with Influnet. We help by message, not by phone, so write your question here and we will answer.\n\n`
        + `In short: post one reel about Influnet and send us its link in the app. You then get Influnet Pro free for ${reward_months === 12 ? 'a year' : `${reward_months} months`}, for as long as the reel stays up.`;
      if (await writeAsTeam(sb, h.user_id, { message, subject: HELP_SUBJECT, by: null })) sent += 1;
    } catch (error) {
      // Not written: it stays on the list, and the next run tries again.
      await sb.from('first_collab_help').update({ status: 'open', handled_at: null }).eq('id', h.id);
      captureException(error, { tags: { feature: 'first_collab', step: 'old_help' } });
    }
  }
  return sent;
}

/** One run of the timer: new offers first, then the reels, then today's reminders. */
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
  await step('reels', async () => {
    const run = await checkReels();
    Object.assign(result, run);
    return run.reels;
  });
  await step('answered', answerOldHelp);
  await step('nudges', async () => {
    const run = await sendReminders(null);
    Object.assign(result, { emailed: run.emailed, held: run.held });
    return run.sent;
  });
  await step('delivered', readReceipts);
  await step('alerts', () => (recordOnly() ? Promise.resolve(0) : readAlertReceipts(sb)));
  await step('acted', async () => must(await sb.rpc('nudge_mark_goals')) as number);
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
