/**
 * Two Apify accounts, used one after the other.
 *
 * APIFY_TOKEN is used first. When that account refuses us (credit used up, key
 * rejected, too many requests) the same lookup is tried with APIFY_TOKEN_BACKUP,
 * and the refusing key is left alone for a while so later lookups go straight to
 * the one that works. After the rest it is tried again, so the first account is
 * picked back up by itself when its credit renews.
 *
 * On 2026-12-28 one account ran out and no creator could sign up for 11 hours.
 *
 * SERVER-ONLY: neither key may reach the client or a log line.
 */
import { logger } from './logger';
import { captureException } from './observability';

export const KEY_REST_MS = 10 * 60_000;

/** Refusals that belong to the account, so another account may well succeed. */
const KEY_PROBLEMS = new Set(['insufficient_funds', 'unauthorized', 'rate_limited']);

interface ApifyKey {
  name: 'main' | 'backup';
  token: string;
}

/** When each key may be tried first again. Per server, like the breaker. */
const restingUntil = new Map<string, number>();

function keys(): ApifyKey[] {
  const main = process.env.APIFY_TOKEN?.trim();
  const backup = process.env.APIFY_TOKEN_BACKUP?.trim();
  const out: ApifyKey[] = [];
  if (main) out.push({ name: 'main', token: main });
  if (backup && backup !== main) out.push({ name: 'backup', token: backup });
  return out;
}

export function isApifyConfigured(): boolean {
  return keys().length > 0;
}

/**
 * Run one lookup, moving on to the other key only when the account is the
 * problem. A timeout or a missing profile would be the same with either, and
 * trying twice would double the wait and the cost.
 */
export async function withApifyKey<T>(run: (token: string) => Promise<T>): Promise<T> {
  const now = Date.now();
  const rests = (k: ApifyKey) => (restingUntil.get(k.token) ?? 0) > now;
  const all = keys();
  // A resting key still goes last rather than being skipped: if the other one
  // fails too, it is worth one more try.
  const order = [...all.filter((k) => !rests(k)), ...all.filter(rests)];

  let lastError: unknown = new Error('No Apify key is configured');
  for (const [i, key] of order.entries()) {
    try {
      const result = await run(key.token);
      restingUntil.delete(key.token);
      return result;
    } catch (err) {
      lastError = err;
      const kind = (err as { kind?: string } | null)?.kind;
      if (!kind || !KEY_PROBLEMS.has(kind)) throw err;
      if (!rests(key)) {
        const next = order[i + 1]?.name ?? null;
        logger.warn('[apify] key refused', { key: key.name, kind, next });
        captureException(err, { tags: { vendor: 'apify', apify_key: key.name }, extra: { kind, next } });
      }
      restingUntil.set(key.token, Date.now() + KEY_REST_MS);
    }
  }
  throw lastError;
}

/** Test seam. Never called in application code. */
export function __resetApifyKeys(): void {
  restingUntil.clear();
}
