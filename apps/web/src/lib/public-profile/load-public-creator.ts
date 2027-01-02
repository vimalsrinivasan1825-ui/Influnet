import { cache } from 'react';
import { cookies } from 'next/headers';
import { createClient } from '@supabase/supabase-js';
import { createTtlCache } from '../ttl-cache';
import { subscriptionsEnabled } from '../entitlements';
import type { RawPublicProfile } from './creator-profile';
import { getInstagramSnapshot } from './get-instagram-snapshot';
import { getYouTubeSnapshot } from './get-youtube-snapshot';
import { getPublicReviews } from './get-reviews';
import { getCreatorPortfolio } from './get-portfolio';
import { getCreatorSocials } from './get-socials';
import { getProfileVisibility } from './get-visibility';
import { getProfileLayout } from './get-layout';
import { creatorLevelUp } from '../level-up';
import { publicDesign } from '../page-designs/server';

/**
 * Everything a public creator page reads that is the same for every visitor.
 *
 * This is the page a creator puts in their bio, so it takes the crowd when one
 * of them talks about us: thousands of signed-out visitors asking for the same
 * dozen reads. For them the answer is shared for a minute per container, and a
 * burst of simultaneous visitors causes one set of reads instead of thousands.
 *
 * A signed-in visitor, and the app's own embedded preview, always read live, so
 * a creator who has just edited their profile sees the change immediately.
 *
 * The `shared*` readers are that shared copy. app/public-profile/[username], the
 * prerendered page signed-out visitors get, uses them directly: it may not look
 * at cookies at all, or Next stops caching it.
 *
 * Only data the anonymous role may read belongs here. Nothing about the VIEWER
 * may ever enter it.
 */
const TTL_MS = 60_000;

const supabaseAnon = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  { auth: { persistSession: false, autoRefreshToken: false } },
);

const profileCache = createTtlCache<RawPublicProfile | null>({ ttlMs: TTL_MS, max: 2000 });
const takenCache = createTtlCache<boolean>({ ttlMs: TTL_MS, max: 2000 });
const extrasCache = createTtlCache<PublicCreatorExtras>({ ttlMs: TTL_MS, max: 500 });

/** True when the request carries no login at all. A login cookie means "read live". */
const isSignedOut = cache(async () =>
  !(await cookies()).getAll().some((c) => /^sb-.+-auth-token/.test(c.name)),
);

async function readCreator(key: string): Promise<RawPublicProfile | null> {
  const { data, error } = await supabaseAnon.rpc('get_public_influencer', { p_slug: key });
  // Thrown, so a database hiccup is never remembered as "no such creator".
  if (error) throw error;
  return (data as RawPublicProfile | null) ?? null;
}

/** check_username_available is the signup availability RPC, open to anon. */
async function readTaken(key: string): Promise<boolean> {
  const { data, error } = await supabaseAnon.rpc('check_username_available', { p_username: key });
  if (error) throw error;
  return data === false;
}

/** These throw on a database error, so the caller decides what a failure means. */
export const sharedPublicCreator = (username: string) => {
  const key = username.toLowerCase();
  return profileCache.get(key, () => readCreator(key));
};
export const sharedUsernameTaken = (username: string) => {
  const key = username.toLowerCase();
  return takenCache.get(key, () => readTaken(key));
};
export const sharedPublicCreatorExtras = (userId: string) =>
  extrasCache.get(userId, () => readExtras(userId));

/**
 * The creator behind a username, or null. `cache` makes the page, its metadata
 * and the creator-or-business check share one read per request.
 */
export const loadPublicCreator = cache(
  async (username: string, live = false): Promise<RawPublicProfile | null> => {
    try {
      return !live && (await isSignedOut())
        ? await sharedPublicCreator(username)
        : await readCreator(username.toLowerCase());
    } catch {
      return null;
    }
  },
);

/** Does any account hold this username? */
export const usernameTaken = cache(async (username: string): Promise<boolean> => {
  try {
    return (await isSignedOut())
      ? await sharedUsernameTaken(username)
      : await readTaken(username.toLowerCase());
  } catch {
    return false;
  }
});

export interface CollaborationStats {
  partners: number;
  projectsTotal: number;
  projectsActive: number;
  projectsCompleted: number;
  firstCollabAt: string | null;
  lastCollabAt: string | null;
}

async function readExtras(userId: string) {
  // Independent reads: one being empty (or its migration unapplied) must never
  // hold up or break the others.
  const [instagram, youtube, reviews, portfolio, visibility, layout, socials, collabs, stats, pro, levelUp, pageDesign, email] = await Promise.all([
    getInstagramSnapshot(userId),
    getYouTubeSnapshot(userId),
    getPublicReviews(userId),
    getCreatorPortfolio(supabaseAnon, userId),
    getProfileVisibility(supabaseAnon, userId),
    getProfileLayout(supabaseAnon, userId),
    getCreatorSocials(supabaseAnon, userId),
    // Brand names from real completed collaborations in-app, so the
    // past-collaborations wall can't be faked.
    supabaseAnon.rpc('get_creator_collaborations', { p_user_id: userId }),
    // Migration 113 — counts only, no partner identities.
    (supabaseAnon.rpc as any)('get_collaboration_stats', { p_user_id: userId }),
    // Is the CREATOR (not the viewer) a Pro subscriber? Gilds their verified
    // seal. The gold seal is public, the same way the verified tick is.
    // `is_pro_public` returns one boolean: no status, no renewal date.
    subscriptionsEnabled()
      ? (supabaseAnon.rpc as any)('is_pro_public', { p_user: userId })
      : Promise.resolve({ data: false }),
    // Migration 216. Public facts only: level, badges, rating, usual reply time.
    creatorLevelUp(userId),
    // Migration 255. Null shows today's page.
    publicDesign(userId),
    // Migration 307. Null unless they switched it on.
    (supabaseAnon.rpc as any)('get_public_email', { p_user_id: userId }),
  ]);
  const row = !stats?.error && Array.isArray(stats?.data) ? stats.data[0] : null;
  const collaborationStats: CollaborationStats | null = row
    ? {
        partners: row.partners_total ?? 0,
        projectsTotal: row.projects_total ?? 0,
        projectsActive: row.projects_active ?? 0,
        projectsCompleted: row.projects_completed ?? 0,
        firstCollabAt: row.first_collab_at ?? null,
        lastCollabAt: row.last_collab_at ?? null,
      }
    : null;
  return {
    instagram, youtube, reviews, portfolio, visibility, layout, socials, collaborationStats,
    autoCollaborations: Array.isArray(collabs.data) ? (collabs.data as string[]) : [],
    ownerIsPro: Boolean(pro?.data),
    levelUp,
    pageDesign,
    publicEmail: typeof email?.data === 'string' ? (email.data as string) : null,
  };
}

export type PublicCreatorExtras = Awaited<ReturnType<typeof readExtras>>;

export async function loadPublicCreatorExtras(userId: string, live = false): Promise<PublicCreatorExtras> {
  return !live && (await isSignedOut())
    ? sharedPublicCreatorExtras(userId)
    : readExtras(userId);
}
