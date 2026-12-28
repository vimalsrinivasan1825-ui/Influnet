/**
 * The caller's own plan, fetched at runtime — the mobile twin of
 * apps/web/src/lib/hooks/use-entitlements.ts.
 *
 * It has to be fetched, never read from a constant: whether paid plans exist
 * at all (`subscriptionsEnabled`) is a server decision with no build-time
 * value in the bundle. GET /api/billing/entitlements is the only source.
 *
 * ── RENDERING ONLY ────────────────────────────────────────────────────────
 * Everything here decides what a button looks like, never what happens when
 * it is pressed. The server answers the same question independently before
 * doing anything, and a client that lies gets a 402 from the API rather than
 * the data.
 *
 * ── Shape ────────────────────────────────────────────────────────────────
 * A tiny zustand store rather than a per-component fetch: a dozen screens read
 * the plan (project list, portfolio, chat, profile, billing), and each
 * re-fetching on mount would hammer the route. One shared copy, refreshed on
 * demand — after a successful upgrade, or on a pull-to-refresh that cares.
 */
import { useEffect } from 'react';
import { create } from 'zustand';
import {
  hasFeature,
  isOverLimit,
  type Entitlements,
  type GatedFeature,
} from '@influnet/core';
import { endpoints } from './api';
import { logger } from './logger';
import { keepHeldPlan, STALE_FREE_MS } from './plan-answer';

interface EntitlementsState {
  entitlements: Entitlements | null;
  /** True until the first fetch settles (either way). */
  loading: boolean;
  /** Resolves when the answer is in; calls made meanwhile share it. */
  load: (opts?: { force?: boolean }) => Promise<void>;
}

let inflight: Promise<void> | null = null;
// Bumped on sign-out, so a late answer never gives one person's plan to another.
let run = 0;
let proSeenAt = 0;
let recheck: ReturnType<typeof setTimeout> | undefined;

export const useEntitlementsStore = create<EntitlementsState>((set, get) => ({
  entitlements: null,
  loading: true,

  load: ({ force = false } = {}) => {
    if (inflight) return inflight;
    if (get().entitlements && !force) return Promise.resolve();

    const mine = run;
    const asked = (async () => {
      try {
        const res = await endpoints.getEntitlements<Entitlements>();
        if (mine !== run) return;
        const held = get().entitlements;
        // On failure we keep whatever we had (or null), which reads as
        // "not Pro" and "cannot do the gated thing" everywhere below. Showing
        // the free view when unsure is the harmless direction — the API still
        // lets an entitled user through.
        if (res.ok && res.data) {
          const now = Date.now();
          if (res.data.tier === 'pro') proSeenAt = now;
          if (keepHeldPlan(held, res.data, proSeenAt, now)) {
            // Ask again once every server copy has forgotten the old answer.
            clearTimeout(recheck);
            recheck = setTimeout(() => void get().load({ force: true }), Math.max(5_000, proSeenAt + STALE_FREE_MS - now));
          } else {
            set({ entitlements: res.data });
          }
        } else if (!held) {
          logger.warn('[entitlements] lookup failed', { status: res.status, error: res.error });
        }
      } catch (err) {
        logger.warn('[entitlements] lookup threw', { err });
      } finally {
        if (mine === run) {
          inflight = null;
          set({ loading: false });
        }
      }
    })();
    inflight = asked;
    return asked;
  },
}));

/** Called on sign-out so the next account does not inherit this one's plan. */
export function resetEntitlements(): void {
  run += 1;
  inflight = null;
  proSeenAt = 0;
  clearTimeout(recheck);
  useEntitlementsStore.setState({ entitlements: null, loading: true });
}

const refresh = () => useEntitlementsStore.getState().load({ force: true });

/**
 * Asks every few seconds until Pro shows, for just after a payment: the server
 * can take up to a minute to agree with itself. Returns a function that stops it.
 */
export function waitForPro(everyMs = 5_000, forMs = 90_000): () => void {
  let stopped = false;
  const until = Date.now() + forMs;
  void (async () => {
    while (!stopped && Date.now() < until) {
      await refresh();
      if (stopped || useEntitlementsStore.getState().entitlements?.tier === 'pro') return;
      await new Promise((r) => setTimeout(r, everyMs));
    }
  })();
  return () => {
    stopped = true;
  };
}

export interface UseEntitlements {
  entitlements: Entitlements | null;
  loading: boolean;
  /** True once loaded and the tier is 'pro'. False while loading — never optimistic. */
  isPro: boolean;
  /** Whether paid plans exist in this deployment at all. */
  enabled: boolean;
  can: (feature: GatedFeature) => boolean;
  /**
   * Force a re-fetch — call after a successful upgrade. The same function on
   * every render: a new one each time made any effect that depends on it ask
   * again after every answer, without end.
   */
  refresh: () => Promise<void>;
}

export function useEntitlements(): UseEntitlements {
  const entitlements = useEntitlementsStore((s) => s.entitlements);
  const loading = useEntitlementsStore((s) => s.loading);
  const load = useEntitlementsStore((s) => s.load);

  useEffect(() => {
    void load();
  }, [load]);

  return {
    entitlements,
    loading,
    isPro: entitlements?.tier === 'pro' && !!entitlements.subscriptionsEnabled,
    enabled: entitlements?.subscriptionsEnabled ?? false,
    can: (feature: GatedFeature) =>
      entitlements ? hasFeature(entitlements.tier, feature) : false,
    refresh,
  };
}

export { isOverLimit };
