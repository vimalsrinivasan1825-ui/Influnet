/**
 * The creator's collab with Influnet itself (migration 224). One answer from the
 * server holds everything; every step sends an action and gets the new state back.
 */
import { createContext, useCallback, useContext, useState } from 'react';
import { indiaDay, type CollabScreenKey, type FirstCollabState } from '@influnet/core';
import { endpoints } from './api';
import { writeFetchCache } from './fetch-cache';
import { useSession } from './session';
import { useFetch } from './use-fetch';

// No freshness time in fetch-cache.ts: the team can move it on at any moment.
const KEY = 'first-collab';

/** Made-up data for Admin > First collab > Screens. Null everywhere else. See app/first-collab/preview.tsx. */
export interface CollabPreview { screen: CollabScreenKey; state: FirstCollabState; name: string }
export const CollabPreviewContext = createContext<CollabPreview | null>(null);
export const useCollabPreview = () => useContext(CollabPreviewContext);
export { inCollabFrame } from './collab-frame';

export type CollabAction = { action: string } & Record<string, unknown>;

export function useFirstCollab() {
  const preview = useCollabPreview();
  const isCreator = useSession((s) => s.profile?.role) === 'influencer' && !preview;
  const fetcher = useCallback(
    () => (isCreator ? endpoints.firstCollab<FirstCollabState>() : Promise.resolve({ ok: true, status: 200, data: null, error: null })),
    [isCreator],
  );
  const { data, error, loading, refreshing, refresh, setData } = useFetch<FirstCollabState>(fetcher, { cacheKey: KEY });
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const step = async (body: CollabAction): Promise<boolean> => {
    if (preview) return false;
    setBusy(body.action);
    setProblem(null);
    const res = await endpoints.firstCollabStep<FirstCollabState>(body);
    setBusy(null);
    if (!res.ok || !res.data) {
      setProblem(res.error || 'That did not go through. Please try again.');
      return false;
    }
    setData(res.data);
    writeFetchCache(KEY, res.data);
    return true;
  };

  if (preview) return { state: preview.state, error: null, loading: false, refreshing: false, refresh, step, busy: null, problem: null, setProblem };
  return { state: data?.enabled ? data : null, error, loading, refreshing, refresh, step, busy, problem, setProblem };
}

/** A look at a screen, for the team's figures. Never in anyone's way. */
export const noteCollabOpen = (where: string) => void endpoints.firstCollabStep({ action: 'open', where }).catch(() => {});

/** Changes once a day, so the opening card greets them about it again tomorrow. */
export const collabNewsId = (status: string) => `collab:${status}:${indiaDay()}`;
