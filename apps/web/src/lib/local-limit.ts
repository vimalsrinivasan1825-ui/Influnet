/**
 * The in-process counter behind lib/rate-limit.ts, on its own so lib/api.ts can
 * use it without importing the limiter (which imports lib/api.ts).
 *
 * Costs no network call and no database write, so it is cheap enough to run on
 * every request. Per container: with N replicas the real ceiling is N times it.
 */
export interface LocalHit {
  ok: boolean;
  remaining: number;
  limit: number;
  resetAt: number;
}

const memStore = new Map<string, { count: number; resetAt: number }>();

export function localHit(fullKey: string, limit: number, windowMs: number): LocalHit {
  const now = Date.now();
  const windowStart = Math.floor(now / windowMs) * windowMs;
  const resetAt = windowStart + windowMs;
  const storeKey = `${fullKey}:${windowStart}`;

  const existing = memStore.get(storeKey);
  const count = (existing?.count ?? 0) + 1;
  memStore.set(storeKey, { count, resetAt });

  // Opportunistic prune of expired windows (cheap; runs ~1/50 calls).
  if (memStore.size > 500 && Math.random() < 0.02) {
    for (const [k, v] of memStore) if (v.resetAt <= now) memStore.delete(k);
  }

  return { ok: count <= limit, remaining: Math.max(0, limit - count), limit, resetAt };
}
