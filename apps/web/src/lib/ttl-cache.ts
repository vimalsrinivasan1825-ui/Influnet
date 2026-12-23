/**
 * A small in-memory cache for answers that many people ask for at once.
 *
 * Two jobs: reuse an answer for `ttlMs`, and when a hundred visitors arrive
 * before the first answer is back, ask once and give all of them that answer.
 *
 * Per container, by design (same reasoning as lib/circuit-breaker.ts): two
 * replicas may disagree for up to `ttlMs`, so only use it where that is fine.
 * Never for money, permissions or another person's private data.
 */
export interface TtlCache<T> {
  get(key: string, load: () => Promise<T>): Promise<T>;
  delete(key: string): void;
  clear(): void;
}

export function createTtlCache<T>(opts: { ttlMs: number; max: number }): TtlCache<T> {
  const entries = new Map<string, { value: T; expiresAt: number }>();
  const loading = new Map<string, Promise<T>>();

  return {
    async get(key, load) {
      const hit = entries.get(key);
      if (hit && hit.expiresAt > Date.now()) return hit.value;

      const pending = loading.get(key);
      if (pending) return pending;

      // A failed load is not remembered: the next caller tries again.
      const p = load()
        .then((value) => {
          entries.delete(key);
          // Oldest first out. Map keeps insertion order.
          while (entries.size >= opts.max) entries.delete(entries.keys().next().value as string);
          entries.set(key, { value, expiresAt: Date.now() + opts.ttlMs });
          return value;
        })
        .finally(() => loading.delete(key));
      loading.set(key, p);
      return p;
    },
    delete: (key) => void entries.delete(key),
    clear: () => entries.clear(),
  };
}
