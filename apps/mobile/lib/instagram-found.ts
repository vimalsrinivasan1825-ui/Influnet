/**
 * What we found on Instagram for the name a creator typed: photo, name, followers.
 * Kept on this phone only, for them alone, so the verify screen can show whose
 * account it is about. It proves nothing and is never sent anywhere.
 */
import { create } from 'zustand';
import { endpoints } from './api';
import { readSnapshot, writeSnapshot } from './boot-cache';
import type { SocialPreview } from './use-social-connect';

const SNAPSHOT = 'instagram-found';
const clean = (h?: string | null) => (h ?? '').trim().replace(/^@/, '').toLowerCase();

export interface InstagramFound {
  handle: string;
  name: string | null;
  avatarUrl: string | null;
  followers: number | null;
  /** Only read on this phone, to guess their city (packages/core/src/places.ts). */
  bio?: string | null;
}
const useStore = create<{ found: InstagramFound | null }>(() => ({ found: null }));

export function rememberInstagram(userId: string | undefined, handle: string, p: SocialPreview | null) {
  if (!userId || !p) return;
  const found = { handle: clean(handle), name: p.displayName, avatarUrl: p.avatarUrl, followers: p.followerCount, bio: p.biography };
  useStore.setState({ found });
  writeSnapshot(userId, SNAPSHOT, found);
}

export async function loadInstagramFound(userId: string | null) {
  const found = userId ? await readSnapshot<InstagramFound>(userId, SNAPSHOT) : null;
  if (found || !userId) useStore.setState({ found });
}

/** Null unless it is about this very name. */
export function useInstagramFound(handle?: string | null) {
  const found = useStore((s) => s.found);
  return found && found.handle === clean(handle) ? found : null;
}

const looked = new Set<string>();

/**
 * For an account made before this was kept, or on another phone. One lookup per name
 * each time the app runs, and none when we already know: lookups are billed.
 */
export async function findInstagramOnce(userId: string | undefined, handle: string) {
  const key = clean(handle);
  if (!userId || !key || looked.has(key)) return;
  looked.add(key);
  if (useStore.getState().found?.handle === key) return;
  if ((await readSnapshot<InstagramFound>(userId, SNAPSHOT))?.handle === key) return loadInstagramFound(userId);
  const res = await endpoints.socialPreview('instagram', key);
  rememberInstagram(userId, key, (res.payload as { profile?: SocialPreview | null } | null)?.profile ?? null);
}
