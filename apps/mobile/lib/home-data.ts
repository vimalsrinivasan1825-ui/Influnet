/**
 * Home's data, loadable from outside the screen.
 *
 * Lives here rather than inside app/(tabs)/home.tsx so the launch screen can
 * start it while the logo is still up (lib/use-boot-progress.ts) and Home
 * mounts onto a payload that is already in the cache — instead of mounting,
 * showing a skeleton, and only THEN starting two round trips in a row.
 *
 * The shapes are typed by the screen that reads them; this module only needs
 * `role` to pick the follow-up endpoints.
 */
import type { ApiResult } from '@influnet/api';
import { endpoints } from './api';
import { PERSISTED_KEYS, fetchCacheEpoch, fetchShared, hasFetchCache, seedFetchCache } from './fetch-cache';
import { readSnapshot } from './boot-cache';

export const HOME_CACHE_KEY = 'home';
/** GET /api/home on its own, which is what Profile shows. Home fills it too. */
export const PROFILE_CACHE_KEY = 'profile-public';
/** The campaign list with no search, shared by Home's rail and the Campaigns tab. */
export const campaignsKey = (mine: boolean) => (mine ? 'campaigns:mine' : 'campaigns:browse');

/**
 * Home first, then the dashboard its `role` selects. Sequential rather than
 * parallel on purpose: the session store may not have loaded a role yet on a
 * cold start, and picking the endpoint off the response is always right where
 * picking it off local state is a race.
 */
export async function loadHomeData<T>(): Promise<ApiResult<T>> {
  const home = await fetchShared(PROFILE_CACHE_KEY, () => endpoints.home<{ role?: string }>());
  if (!home.ok || !home.data) {
    return { ok: false, status: home.status, error: home.error, data: null };
  }

  const creator = home.data.role === 'influencer';

  // The campaigns are not here: they are at the foot of Home, which asks for them
  // when the reader gets there (components/home-campaigns-part.tsx).
  const dashboard = await (creator ? endpoints.influencerDashboard('month') : endpoints.businessDashboard('month'));

  // A failed dashboard costs the charts, not the screen.
  return {
    ok: true,
    status: home.status,
    error: null,
    data: {
      home: home.data,
      dashboard: dashboard.ok ? dashboard.data : null,
    } as T,
  };
}

/**
 * Get Home ready to paint, for the launch screen to wait on.
 *
 * Starts the live request immediately, then looks for last launch's snapshot:
 * if there is one, Home can open on it now (the live copy replaces it a moment
 * later); if not, this waits for the live copy. Resolves either way — a failed
 * load is Home's own error state to show, not a reason to hold the splash.
 */
export async function warmHome(userId: string): Promise<void> {
  const live = fetchShared(HOME_CACHE_KEY, loadHomeData);
  // The other lists too, so each tab opens on last launch's copy.
  const epoch = fetchCacheEpoch();
  const seed = async (key: string) => seedFetchCache(key, await readSnapshot(userId, key), epoch);
  for (const key of PERSISTED_KEYS) if (key !== HOME_CACHE_KEY) void seed(key);
  if (!hasFetchCache(HOME_CACHE_KEY)) await seed(HOME_CACHE_KEY);
  if (hasFetchCache(HOME_CACHE_KEY)) return;
  await live;
}
