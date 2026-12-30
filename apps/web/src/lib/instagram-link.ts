// Does a verified creator still have their Influnet link on Instagram?
//
// Report only (migration 253). Nothing here, and nothing it calls, changes what
// a creator can see or do: it reads a profile and writes down an answer in the
// instagram_link_* tables. Reminders, pausing and the badge are not built.
//
// The one rule that matters: "I could not tell" is never "removed".

import type { SupabaseClient } from '@supabase/supabase-js';
import type { HikerInstagramUser } from './hikerapi';
import { activeProvider } from './instagram';
import { logger } from './logger';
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
  caller: 'snapshot' | 'reel' | 'batch';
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
