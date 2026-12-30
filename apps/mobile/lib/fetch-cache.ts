/**
 * What the app remembers of the server's answers, and for how long it may use
 * them without asking again. No React here: lib/use-fetch.ts is the hook.
 *
 * Three rules:
 *   1. Data is reused without a request only inside its freshness time
 *      (freshFor). A key that is not listed is always asked for again, so a new
 *      screen is never stale by accident.
 *   2. Anything that may have changed the data ends that time at once: a write
 *      from this phone (noteWrite, called by the API client) or a live update
 *      (lib/realtime.ts). The old copy still paints; the next look refetches.
 *   3. Two callers wanting the same key at the same moment share one request.
 */
import type { ApiResult } from '@influnet/api';
import { snapshotUser, writeSnapshot } from './boot-cache';
import { forgetChats } from './chat-cache';

const SECOND = 1000;
const MINUTE = 60 * SECOND;

/**
 * Payments, project stages, one project, verification, notifications and
 * devices are left out on purpose: those are always asked for again.
 */
const FRESH_MS: Record<string, number> = {
  projects: 30 * SECOND,
  requests: 30 * SECOND,
  conversations: 30 * SECOND,
  home: 2 * MINUTE,
  'campaigns:browse': 2 * MINUTE,
  'campaigns:mine': 2 * MINUTE,
  'campaigns:applied': 30 * SECOND,
  'profile-viewers': 2 * MINUTE,
  'profile-public': 5 * MINUTE,
  'profile-full': 5 * MINUTE,
  portfolio: 5 * MINUTE,
  connections: 5 * MINUTE,
  contacts: 5 * MINUTE,
  'personal-projects': 5 * MINUTE,
  reminders: 5 * MINUTE,
  socials: 5 * MINUTE,
  'social-analytics': 5 * MINUTE,
};

export const freshFor = (key: string): number => FRESH_MS[key] ?? 0;

/** Also kept on disk (lib/boot-cache.ts), so a cold start paints them at once. */
export const PERSISTED_KEYS = [
  'home',
  'projects',
  'requests',
  'conversations',
  'campaigns:browse',
  'campaigns:mine',
] as const;
const PERSISTED = new Set<string>(PERSISTED_KEYS);

interface Pending {
  promise: Promise<ApiResult<unknown>>;
  /** Something changed after this was sent, so its answer may miss the change. */
  stale: boolean;
}

/** Last good payload per key. Never a source of truth; dropped on sign-out. */
const cache = new Map<string, unknown>();
/** When each entry came off the network. 0 = ask again at the next look. */
const fetchedAt = new Map<string, number>();
/** The latest request per key. Only the latest may write to the cache. */
const pending = new Map<string, Pending>();
/** Bumped on sign-out, so a slow disk read cannot seed the next account. */
let epoch = 0;

export const fetchCacheEpoch = () => epoch;
export const hasFetchCache = (key: string) => cache.has(key);
export const peekFetchCache = <T>(key: string) => cache.get(key) as T | undefined;

export function isFetchFresh(key: string): boolean {
  if (!cache.has(key)) return false;
  const age = Date.now() - (fetchedAt.get(key) ?? 0);
  // A negative age means the phone's clock was moved back: do not trust it.
  return age >= 0 && age < freshFor(key);
}

function persist(key: string, data: unknown) {
  const uid = snapshotUser();
  if (uid && PERSISTED.has(key)) writeSnapshot(uid, key, data);
}

/** A change the screen made itself. Does not count as hearing from the server. */
export function writeFetchCache(key: string, data: unknown) {
  // An answer already on its way predates this change and must not replace it.
  pending.delete(key);
  cache.set(key, data);
  persist(key, data);
}

/** Drop everything. Called on sign-out so the next account starts clean. */
export function clearFetchCache() {
  epoch += 1;
  cache.clear();
  fetchedAt.clear();
  pending.clear();
  forgetChats();
}

/** Drop one entry, for when a mutation elsewhere invalidates a screen. */
export function invalidateFetchCache(key: string) {
  cache.delete(key);
  markFetchStale(key);
}

/** Keep painting this, but ask the server at the next look. */
export function markFetchStale(key: string) {
  fetchedAt.delete(key);
  const p = pending.get(key);
  if (p) p.stale = true;
}

export function markAllFetchStale() {
  fetchedAt.clear();
  for (const p of pending.values()) p.stale = true;
}

/** Writes that change nothing any cached screen shows. */
const HARMLESS_WRITES = [
  '/api/profile/push-token',
  '/api/notifications',
  '/api/announcements',
  '/api/level-up',
  '/api/app-cards',
  '/api/stream/',
  '/api/uploads/',
  '/api/auth/',
  '/api/phone-otp/',
  '/api/feedback',
  '/api/creators/',
];

/**
 * This phone changed something on the server. Everything is marked, not a list
 * per action: accepting one request moves Requests, Projects, Messages, Home
 * and Profile, and a list somebody forgets to extend shows old data. Writes are
 * rare next to screen changes, so this costs little.
 */
export function noteWrite(path: string) {
  if (HARMLESS_WRITES.some((p) => path.startsWith(p))) return;
  markAllFetchStale();
}

/**
 * Paint-fast seed from a last-launch snapshot. Never overwrites anything, and
 * is marked stale so the screen still asks the server when it opens.
 */
export function seedFetchCache(key: string, data: unknown, readInEpoch = epoch) {
  if (readInEpoch !== epoch || cache.has(key) || data == null) return;
  cache.set(key, data);
}

/**
 * Ask the server, sharing one request between everyone waiting for this key.
 * `force` always sends a new one: a pull to refresh, or the same key with a
 * different question (a longer page).
 */
export function fetchShared<T>(
  key: string,
  fetcher: () => Promise<ApiResult<T>>,
  { force = false }: { force?: boolean } = {},
): Promise<ApiResult<T>> {
  const now = pending.get(key);
  if (now && !now.stale && !force) return now.promise as Promise<ApiResult<T>>;

  const mine: Pending = { stale: false, promise: Promise.resolve() as never };
  pending.set(key, mine);
  const promise = fetcher()
    .catch(
      (err): ApiResult<T> => ({
        ok: false,
        status: 0,
        data: null,
        error: err instanceof Error ? err.message : 'Request failed',
      }),
    )
    .then((res) => {
      // Replaced by a newer request, a local change or a sign-out.
      if (pending.get(key) !== mine) return res;
      pending.delete(key);
      if (res.ok && res.data !== null) {
        cache.set(key, res.data);
        fetchedAt.set(key, mine.stale ? 0 : Date.now());
        persist(key, res.data);
      }
      return res;
    });
  mine.promise = promise as Promise<ApiResult<unknown>>;
  return promise;
}
