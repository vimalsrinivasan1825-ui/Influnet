/**
 * Minimal data-fetching hook, stale-while-revalidate.
 *
 * Deliberately not React Query: the app's screens are all "load on focus, pull
 * to refresh", and one small hook that every screen uses the same way is easier
 * to reason about than a cache layer nobody has tuned.
 *
 * The three states are kept strictly separate, because collapsing them is what
 * made the app feel slow:
 *
 *   loading    — there is nothing to render yet. Shows a skeleton.
 *   refreshing — the user pulled to refresh. Shows the spinner they asked for.
 *   (silent)   — a background revalidate. Shows nothing at all.
 *
 * Screens that pass a `cacheKey` keep their last payload (lib/fetch-cache.ts), so
 * returning to one paints instantly. Whether it also asks the server again
 * depends on the key's freshness time there: inside it, no request is sent.
 */
import { startTransition, useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import type { ApiResult } from '@influnet/api';
import { fetchShared, isFetchFresh, peekFetchCache, writeFetchCache } from './fetch-cache';

export { invalidateFetchCache } from './fetch-cache';

export interface FetchState<T> {
  data: T | null;
  error: string | null;
  loading: boolean;
  refreshing: boolean;
  refresh: () => void;
  /**
   * Refetch with no visible state change — no skeleton, no pull-to-refresh
   * spinner. For updates the user did not ask for (a realtime event, an app
   * resume): showing them a spinner for something they didn't trigger reads as
   * the app being busy rather than as their data being current.
   */
  revalidate: () => void;
  /** Replace local data without a round trip, e.g. after a mutation. */
  setData: (updater: T | null | ((prev: T | null) => T | null)) => void;
}

/** The same answer again keeps the old object, so the screen is not redrawn for nothing. */
const same = (a: unknown, b: unknown) => a === b || (!!a && !!b && JSON.stringify(a) === JSON.stringify(b));

export function useFetch<T>(
  fetcher: () => Promise<ApiResult<T>>,
  {
    refetchOnFocus = true,
    cacheKey,
  }: { refetchOnFocus?: boolean; cacheKey?: string } = {}
): FetchState<T> {
  const cached = cacheKey ? peekFetchCache<T>(cacheKey) : undefined;

  const [data, setData] = useState<T | null>(cached ?? null);
  const [error, setError] = useState<string | null>(null);
  // Something to show already means we are not loading, whatever the network
  // is doing.
  const [loading, setLoading] = useState(cached === undefined);
  const [refreshing, setRefreshing] = useState(false);

  // Keep the latest fetcher without making it a dependency — screens define it
  // inline, so a dependency would re-run this every render.
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;

  const keyRef = useRef(cacheKey);
  keyRef.current = cacheKey;

  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  /**
   * Generation counter — bumped by every fetch AND every manual `setData`.
   *
   * Without this, a background refetch and an optimistic local write can race:
   * a silent revalidate starts on focus, a screen calls `setData` to flip a
   * switch instantly before that request returns, and then the OLDER request
   * resolves with the pre-toggle server value and overwrites the optimistic
   * one unconditionally. Visually that is a toggle that flips, silently snaps
   * back, and only settles to the right value once a later fetch happens to
   * land — which is exactly the "glitch, corrects itself a second later" bug
   * this was written to fix (see togglePortfolioItemVisible in profile.tsx).
   *
   * Each `run` captures the generation BEFORE it awaits and only applies its
   * result if nothing newer — another `run` or a manual `setData` — has
   * happened since. A fetch that loses the race is discarded, not applied.
   */
  const generation = useRef(0);

  const hasData = useRef(false);
  hasData.current = data !== null;

  const run = useCallback(async (mode: 'initial' | 'pull' | 'silent', force = mode === 'pull') => {
    if (mode === 'pull') setRefreshing(true);
    const myGen = ++generation.current;

    // Joins a request already on its way for this key, unless `force`.
    const key = keyRef.current;
    const res = key
      ? await fetchShared(key, () => fetcherRef.current(), { force })
      : await fetcherRef.current();
    if (!mounted.current || myGen !== generation.current) return;

    if (res.ok) {
      const show = () => {
        setData((prev) => (same(prev, res.data) ? prev : res.data));
        setError(null);
      };
      // News nobody asked for gives way to a finger on the screen.
      if (mode === 'silent' && hasData.current) startTransition(show);
      else show();
    } else {
      // A failed background revalidate keeps the stale content on screen — the
      // user is reading something that was true a moment ago, which beats
      // replacing it with an error they didn't ask for.
      if (mode !== 'silent' || !hasData.current) setError(res.error);
    }

    setLoading(false);
    setRefreshing(false);
  }, []);

  useEffect(() => {
    // Still fresh, or loaded a moment ago by the launch screen: nothing to ask.
    if (cacheKey && isFetchFresh(cacheKey)) {
      setLoading(false);
      return;
    }
    void run(cached === undefined ? 'initial' : 'silent');
    // Intentionally once per mount: `cached` is only read to choose the first
    // mode, and re-running on it would loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run]);

  // Coming back from a detail screen should show the result of what you did
  // there: any write marks the cache stale, so this refetches, silently. Inside
  // the freshness time it only picks up what another screen loaded meanwhile.
  // Skip the very first focus — the mount effect already covers it.
  const firstFocus = useRef(true);
  useFocusEffect(
    useCallback(() => {
      if (firstFocus.current) {
        firstFocus.current = false;
        return;
      }
      if (!refetchOnFocus) return;
      const key = keyRef.current;
      if (key && isFetchFresh(key)) {
        const latest = peekFetchCache<T>(key);
        if (latest !== undefined) {
          generation.current += 1;
          setData(latest);
          setError(null);
          setLoading(false);
          setRefreshing(false);
        }
        return;
      }
      void run('silent');
    }, [run, refetchOnFocus])
  );

  return {
    data,
    error,
    loading,
    refreshing,
    refresh: () => void run('pull'),
    // Never joins: the caller knows something changed, or asks a new question.
    revalidate: () => void run('silent', true),
    setData: (updater) => {
      // Nothing loaded yet and nothing to say: leave the first load alone, or its answer
      // would be thrown away and the screen would wait for ever.
      if (!hasData.current && typeof updater === 'function' && (updater as (p: T | null) => T | null)(null) === null) return;
      // Bump the generation FIRST: any fetch already in flight is now stale
      // and must lose the race to this write when it resolves — see the note
      // on `generation` above.
      generation.current += 1;
      // The load it just outran can no longer say it is finished.
      setLoading(false);
      setRefreshing(false);
      setData((prev) => {
        const next =
          typeof updater === 'function' ? (updater as (p: T | null) => T | null)(prev) : updater;
        if (keyRef.current && next !== null) writeFetchCache(keyRef.current, next);
        return next;
      });
    },
  };
}
