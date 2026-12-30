/**
 * The short signup, its lock, and the cards that come up when the app opens
 * (migration 245). Every function there is service role only, so the id passed in
 * is trusted: it must be the signed-in user's own, except in `lockedAmong`.
 */
import type { AppCard, CreatorSetup } from '@influnet/core';
import { logger } from '@/lib/logger';
import { notifyUser } from '@/lib/notify';
import { serviceRoleClient } from '@/lib/supabase/service';

type Mode = 'off' | 'test' | 'everyone';

/** What applies until someone chooses in the console. Only dev sets it. */
export function cardsDefaultMode(): Mode {
  const v = process.env.APP_CARDS_DEFAULT;
  return v === 'test' || v === 'everyone' ? v : 'off';
}

async function call<T>(fn: string, args: Record<string, unknown>): Promise<T | null> {
  try {
    const admin = serviceRoleClient();
    if (!admin) return null;
    const { data, error } = await (admin.rpc as any)(fn, args);
    if (error) {
      logger.error(`creator-setup: ${fn} failed`, { error: error.message });
      return null;
    }
    return (data ?? null) as T | null;
  } catch (err) {
    logger.error(`creator-setup: ${fn} threw`, { error: String(err) });
    return null;
  }
}

/** The account was made by the short signup: locked until Instagram is proven. */
export async function beginShortSignup(userId: string): Promise<void> {
  await call('creator_setup_begin', { p_user: userId, p_short: true });
}

/** Unreadable counts as not locked; the database triggers still refuse. */
export const isInstagramLocked = async (userId: string) => (await call<boolean>('instagram_locked', { p_user: userId })) === true;

/** Which of these creators brands may not find yet. */
export async function lockedAmong(ids: Iterable<string | null | undefined>): Promise<Set<string>> {
  const list = [...new Set([...ids].filter((v): v is string => !!v))];
  if (!list.length) return new Set();
  const rows = await call<(string | { instagram_locked_among: string })[]>('instagram_locked_among', { p_users: list });
  return new Set((rows ?? []).map((r) => (typeof r === 'string' ? r : r.instagram_locked_among)));
}

export const creatorSetup = (userId: string) => call<CreatorSetup>('creator_setup_state', { p_user: userId });
/** `seen`: the new features this phone has opened; null from an app too old to say. */
export const nextAppCard = (userId: string, seen: string[] | null) =>
  call<AppCard>('app_card_next', { p_user: userId, p_default: cardsDefaultMode(), p_seen: seen });
export const markAppCard = (userId: string, card: string, action: 'shown' | 'tapped') =>
  call<null>('app_card_mark', { p_user: userId, p_card: card, p_action: action });

/**
 * The owner of `handle` just verified it. The database already took the name from
 * everyone else who had typed it (migration 246); this tells them, once each.
 */
export async function tellLostInstagram(handle: string): Promise<void> {
  const rows = await call<{ user_id: string; handle: string }[]>('take_lost_instagram', { p_handle: handle });
  for (const r of rows ?? []) {
    await notifyUser({
      userId: r.user_id,
      type: 'verification',
      title: 'Add your own Instagram',
      body: `@${r.handle} was verified by its owner, so it is no longer on your account. Add yours and verify it to go on.`,
      link: '/dashboard/verification',
    });
  }
}
