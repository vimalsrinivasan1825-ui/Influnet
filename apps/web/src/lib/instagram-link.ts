// Does a verified creator still have their Influnet link on Instagram?
//
// This reads a profile and writes down an answer. The database decides what the
// answer means (migration 258): ask for the link back, end the verification, or
// give it back. With the mode on 'report' nothing happens to anyone but test accounts.
//
// The one rule that matters: "I could not tell" is never "removed".

import type { SupabaseClient } from '@supabase/supabase-js';
import type { HikerInstagramUser } from './hikerapi';
import { activeProvider } from './instagram';
import { logger } from './logger';
import { deliverEmail } from './email/policy';
import { notifyUser } from './notify';
import { serviceRoleClient } from './service-client';
import { bioLinksToUsername, profileLinksToUsername } from './verification-ownership';

export type LinkResult = 'present' | 'missing' | 'old_link' | 'unknown';

export type LinkReason =
  | 'link_found'
  | 'links_checked'
  | 'bio_text_only'
  | 'previous_username'
  | 'no_username'
  | 'not_found'
  | 'wrong_account'
  | 'private'
  | 'no_links_field'
  | 'no_numbers'
  | 'provider_error'
  | 'batch_fault';

export interface LinkExpectation {
  /** The Instagram name this creator proved. */
  handle: string;
  /** Instagram's own account number, once we have seen it. */
  instagramId?: string | null;
  /** Their Influnet username today: the tail of the link we look for. */
  username: string;
  /** Usernames they have had before. */
  previousUsernames?: (string | null | undefined)[];
}

export interface LinkAnswer {
  result: LinkResult;
  reason: LinkReason;
  /** Set only when the profile was the account we meant. */
  instagramId: string | null;
}

const key = (s: string | null | undefined) => (s ?? '').trim().replace(/^@+/, '').toLowerCase();

const unknown = (reason: LinkReason, instagramId: string | null = null): LinkAnswer =>
  ({ result: 'unknown', reason, instagramId });

/** Turn a fetched profile into an answer. Pure: no reads, no writes. */
export function judgeLink(profile: HikerInstagramUser | null, expected: LinkExpectation): LinkAnswer {
  // The matcher only takes this shape. Anything else would read as "missing".
  if (!/^[a-z0-9_.]{3,30}$/i.test(expected.username)) return unknown('no_username');
  if (!profile) return unknown('not_found');

  // The account number survives a rename and exposes a reused name.
  const sameAccount = expected.instagramId && profile.pk
    ? profile.pk === expected.instagramId
    : key(profile.username) !== '' && key(profile.username) === key(expected.handle);
  if (!sameAccount) return unknown('wrong_account');
  const id = profile.pk || null;

  if (profile.isPrivate) return unknown('private', id);
  if (profileLinksToUsername(profile.externalUrls, expected.username)) {
    return { result: 'present', reason: 'link_found', instagramId: id };
  }

  // Not found so far. Saying so needs the whole list and a profile that was really read.
  if (profile.linksKnown !== true) return unknown('no_links_field', id);
  if (profile.followerCount == null) return unknown('no_numbers', id);

  const old = (expected.previousUsernames ?? []).some(
    (name) => name && key(name) !== key(expected.username) && profileLinksToUsername(profile.externalUrls, name),
  );
  if (old) return { result: 'old_link', reason: 'previous_username', instagramId: id };

  // Typed in the bio, so not tappable. Counted apart: some verified this way long ago.
  if (profile.biography && bioLinksToUsername(profile.biography, expected.username)) {
    return { result: 'missing', reason: 'bio_text_only', instagramId: id };
  }
  return { result: 'missing', reason: 'links_checked', instagramId: id };
}

export interface LinkContext {
  source: 'free' | 'batch';
  caller: 'snapshot' | 'reel' | 'batch' | 'verify' | 'admin';
  provider: string;
  /** The paid batch this answer belongs to. */
  runId?: number | null;
  costUsd?: number;
}

interface ExpectRow {
  handle: string;
  instagram_id: string | null;
  username: string | null;
  previous: (string | null)[] | null;
}

/**
 * What we expect to find for this creator, or null when there is nothing to
 * check: the mode is off, or they have no verified Instagram.
 */
export async function expectationFor(db: SupabaseClient, userId: string): Promise<LinkExpectation | null> {
  const { data, error } = await db.rpc('instagram_link_expect', { p_user: userId });
  if (error) throw new Error(error.message);
  return asExpectation(data);
}

function asExpectation(data: unknown): LinkExpectation | null {
  const row = data as ExpectRow | null;
  if (!row?.handle) return null;
  return {
    handle: row.handle,
    instagramId: row.instagram_id,
    username: row.username ?? '',
    previousUsernames: row.previous ?? [],
  };
}

/** Write one answer down. The database decides what it means for the next check. */
export async function recordLinkAnswer(
  db: SupabaseClient,
  userId: string,
  answer: LinkAnswer,
  context: LinkContext,
): Promise<void> {
  const { error } = await db.rpc('instagram_link_record', {
    p_user: userId,
    p_source: context.source,
    p_caller: context.caller,
    p_provider: context.provider,
    p_result: answer.result,
    p_reason: answer.reason,
    p_instagram_id: answer.instagramId,
    p_run: context.runId ?? null,
    p_cost_usd: context.costUsd ?? 0,
  });
  if (error) throw new Error(error.message);
  await tellCreator(db, userId);
}

const NEWS = {
  removed: {
    title: 'Your Influnet link is missing',
    body: 'It was on your Instagram, but it is not there now. Put it back so brands keep finding you.',
  },
  paused: {
    title: 'Put your link back to be verified again',
    body: 'Your Influnet link is still off your Instagram, so your verification has ended. It returns as soon as the link does.',
  },
} as const;

/**
 * One notification when they are asked for it, one if the verification ends; an email
 * instead when no phone of theirs could be reached. Never throws.
 */
export async function tellCreator(db: SupabaseClient, userId: string): Promise<void> {
  try {
    const { data } = await db.rpc('instagram_link_take_news', { p_user: userId });
    const news = NEWS[data as keyof typeof NEWS] as (typeof NEWS)[keyof typeof NEWS] | undefined;
    if (!news) return;
    const link = '/dashboard/verification';
    let reached = false;
    await notifyUser({
      userId, type: 'verification', ...news, link, inline: true,
      onPush: (sent) => { reached = !!sent?.some((s) => s.ticket?.status === 'ok'); },
    });
    if (!reached) {
      await deliverEmail({
        userId, templateId: 'generic', categoryOverride: 'account',
        data: { ...news, link, ctaLabel: 'Put my link back' },
        dedupeKey: `instagram-link:${userId}:${String(data)}:${new Date().toISOString().slice(0, 10)}`,
      });
    }
  } catch (error) {
    logger.warn('[instagram-link] could not tell the creator', { err: error instanceof Error ? error.message : String(error) });
  }
}

/** What an admin's look found: the answer, and the links that are on the profile. */
export interface AdminLook extends LinkAnswer {
  links: string[];
}

/**
 * One creator, because an admin asked: it works while the checks are off too, and is
 * then only written down (migration 263). `not_verified` when there is no proven
 * Instagram, `unreadable` when Instagram gave nothing; neither changes anything.
 */
export async function lookForAdmin(
  db: SupabaseClient,
  userId: string,
  read: (handle: string) => Promise<HikerInstagramUser | null>,
): Promise<AdminLook | 'not_verified' | 'unreadable'> {
  const { data, error } = await db.rpc('instagram_link_look', { p_user: userId });
  if (error) throw new Error(error.message);
  const expected = asExpectation(data);
  if (!expected) return 'not_verified';
  const profile = await read(expected.handle).catch(() => null);
  if (!profile) return 'unreadable';
  const answer = judgeLink(profile, expected);
  await recordLinkAnswer(db, userId, answer, { source: 'free', caller: 'admin', provider: activeProvider() });
  // Links of an account that is not theirs would only mislead.
  return { ...answer, links: answer.reason === 'wrong_account' ? [] : (profile.externalUrls ?? []).slice(0, 10) };
}

export interface LinkForApp {
  state: 'removed' | 'paused';
  handle: string;
  days_left: number | null;
}

/** What this creator is being asked about their link, or null when all is well. */
export async function linkForApp(userId: string): Promise<LinkForApp | null> {
  const db = serviceRoleClient();
  if (!db) return null;
  const { data, error } = await db.rpc('instagram_link_for_app', { p_user: userId });
  if (error) throw new Error(error.message);
  return (data as LinkForApp | null) ?? null;
}

/**
 * The creator says the link is back. True when it is, and then everything that was
 * paused returns. A try that does not find it is not written down: looking at once
 * must never bring the day closer.
 */
export async function linkIsBack(userId: string, profile: HikerInstagramUser | null): Promise<boolean> {
  const db = serviceRoleClient();
  if (!db) throw new Error('no service role');
  const expected = await expectationFor(db, userId);
  if (!expected) return true;
  const answer = judgeLink(profile, expected);
  if (answer.result !== 'present') return false;
  await recordLinkAnswer(db, userId, answer, { source: 'free', caller: 'verify', provider: activeProvider() });
  return true;
}

/**
 * The free check: compare links on a profile somebody already paid to read.
 * Never throws, and callers do not wait for it.
 */
export async function checkLinkForFree(
  userId: string,
  profile: HikerInstagramUser | null,
  caller: 'snapshot' | 'reel',
): Promise<void> {
  try {
    if (!profile) return;
    const db = serviceRoleClient();
    if (!db) return;
    const expected = await expectationFor(db, userId);
    if (!expected) return;
    await recordLinkAnswer(db, userId, judgeLink(profile, expected), {
      source: 'free',
      caller,
      provider: activeProvider(),
    });
  } catch (error) {
    logger.warn('[instagram-link] free check failed (non-fatal)', {
      err: error instanceof Error ? error.message : String(error),
    });
  }
}
