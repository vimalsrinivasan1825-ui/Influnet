/**
 * Which plan answer to believe.
 *
 * The server runs several copies, and each one remembers a person's plan for up
 * to a minute. Right after Pro is switched on, one copy says Pro while another
 * still says Free. Showing whichever answered last made the Plan screen flip
 * between the two (owner, 2026-12-28), so a sudden "Free" has to last longer
 * than that memory before it is shown.
 */
import type { Entitlements } from '@influnet/core';

/** A little over the minute a server copy may remember (CACHE_TTL_MS in the web app's lib/entitlements.ts). */
export const STALE_FREE_MS = 75_000;

type Plan = Pick<Entitlements, 'tier' | 'status' | 'currentPeriodEnd' | 'graceUntil' | 'subscriptionsEnabled'>;

/**
 * True to keep showing `held` instead of `next`.
 * @param proSeenAt when the server last said Pro, in ms.
 */
export function keepHeldPlan(held: Plan | null, next: Plan, proSeenAt: number, now: number): boolean {
  if (!held) return false;
  // "unknown" is the server saying it could not read the plan, not an answer.
  if (next.status === 'unknown') return true;
  if (held.tier !== 'pro' || next.tier === 'pro' || !next.subscriptionsEnabled) return false;
  // A plan that has run out may end at once.
  const end = Math.max(
    held.currentPeriodEnd ? new Date(held.currentPeriodEnd).getTime() : Infinity,
    held.graceUntil ? new Date(held.graceUntil).getTime() : 0,
  );
  return end > now && now - proSeenAt < STALE_FREE_MS;
}

/** How long after the team approves a payment "switching on" is still the honest thing to say. */
const SWITCHING_ON_MS = 10 * 60_000;

/** The team has approved, and the plan answer has not caught up yet. */
export function isSwitchingOn(
  request: { status: string; handled_at?: string | null } | null | undefined,
  isPro: boolean,
  now: number,
): boolean {
  if (isPro || request?.status !== 'approved' || !request.handled_at) return false;
  return now - new Date(request.handled_at).getTime() < SWITCHING_ON_MS;
}
