// Threads handler. Reads the public profile page, which needs no login and costs
// nothing; the official Apify actor is the way round when Threads will not show it.
//
// Checked live 2026-12-30: the page carries the bio, the owner's links and the
// exact follower count. A name that does not exist lands on the login page, and so
// could a server Threads has blocked. That page alone therefore never means "no
// such account": the actor answers it.

import { normalizeSocialHandle, socialProfileUrl } from '@influnet/core';
import { logger } from '../logger';
import { SocialProviderError, toNumber, type SocialHandler, type SocialProfile } from './types';
import { ACTORS, isDemoOutput, runActor } from './apify';

const PLATFORM = 'threads' as const;
const PAGE_TIMEOUT_MS = 12_000;
const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);

function normalizeHandle(raw: string | null | undefined): string | null {
  const handle = normalizeSocialHandle(PLATFORM, raw)?.toLowerCase();
  return handle && /^[a-z0-9._]{1,30}$/.test(handle) ? handle : null;
}
const profileUrl = (handle: string) => socialProfileUrl(PLATFORM, handle) ?? 'https://www.threads.com/';

/** The page and the actor describe a person the same way. */
function mapUser(u: any, handle: string): SocialProfile {
  const links: unknown[] = Array.isArray(u.bio_links) ? u.bio_links : [];
  const pictures: any[] = Array.isArray(u.hd_profile_pic_versions) ? u.hd_profile_pic_versions : [];
  return {
    platform: PLATFORM,
    handle,
    url: profileUrl(handle),
    displayName: text(u.full_name),
    biography: text(u.biography),
    links: links.map((l: any) => l?.url).filter((l): l is string => typeof l === 'string' && !!l),
    followerCount: toNumber(u.follower_count),
    avatarUrl: text(pictures.at(-1)?.url) ?? text(u.profile_pic_url),
    isVerified: typeof u.is_verified === 'boolean' ? u.is_verified : null,
    isPrivate: Boolean(u.text_post_app_is_private),
    postsCount: null,
    recentPosts: [],
  };
}

/** The profile's own record: the one with a bio AND this name. Others on the page wrote posts. */
function findUser(node: unknown, handle: string): any | null {
  if (!node || typeof node !== 'object') return null;
  const o = node as Record<string, unknown>;
  if ('biography' in o && 'bio_links' in o && typeof o.username === 'string' && o.username.toLowerCase() === handle) return o;
  for (const v of Object.values(o)) {
    const hit = findUser(v, handle);
    if (hit) return hit;
  }
  return null;
}

/** Null when the page does not show this person's profile, whatever the reason. */
export function parseThreadsPage(html: string, handle: string): SocialProfile | null {
  for (const m of html.matchAll(/<script type="application\/json"[^>]*>([\s\S]*?)<\/script>/g)) {
    if (!m[1].includes('"bio_links"')) continue;
    try {
      const user = findUser(JSON.parse(m[1]), handle);
      if (user) return mapUser(user, handle);
    } catch {
      // One unreadable block says nothing about the next.
    }
  }
  return null;
}

async function readPage(handle: string): Promise<SocialProfile | null> {
  try {
    const res = await fetch(profileUrl(handle), {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
        Accept: 'text/html',
        'Accept-Language': 'en-US,en;q=0.9',
        'Sec-Fetch-Dest': 'document',
        'Sec-Fetch-Mode': 'navigate',
        'Sec-Fetch-Site': 'none',
      },
      signal: AbortSignal.timeout(PAGE_TIMEOUT_MS),
      cache: 'no-store',
    });
    return res.ok ? parseThreadsPage(await res.text(), handle) : null;
  } catch (err) {
    logger.warn('threads: page read failed', { error: String(err) });
    return null;
  }
}

async function fetchProfile(rawHandle: string): Promise<SocialProfile | null> {
  const handle = normalizeHandle(rawHandle);
  if (!handle) return null;
  const page = await readPage(handle);
  if (page) return page;

  // How often this line shows is how often the free way is failing.
  logger.info('threads: page gave no profile, asking the actor');
  const items = await runActor(PLATFORM, ACTORS.threads(), { usernames: [handle] });
  if (isDemoOutput(items)) throw new SocialProviderError(PLATFORM, 'not_supported', 'The Threads actor returned demo output');
  const found = items.find((i) => typeof i?.username === 'string' && i.username.toLowerCase() === handle && !i.error);
  if (found) return mapUser(found, handle);
  if (items.some((i) => i?.isProfileNotExist === true)) return null;
  throw new SocialProviderError(PLATFORM, 'unknown', 'Threads could not be read');
}

export const threadsHandler: SocialHandler = {
  platform: PLATFORM,
  supported: true,
  // The page needs no key; without Apify a miss is a failure, never "not found".
  isConfigured: () => true,
  normalizeHandle,
  profileUrl,
  fetchProfile,
};
