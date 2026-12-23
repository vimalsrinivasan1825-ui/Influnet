import { createClient as createSupabaseClient } from '@supabase/supabase-js';

/**
 * Best-effort visibility into the rate limiter (rate-limit.ts), for the admin
 * console.
 *
 * Hits are added up in memory and written together (migration 214). This used
 * to write to the database once per rate-limited request, which made the
 * limiter one of the busiest writers in the system exactly when traffic peaked.
 * A container that stops loses at most one interval of statistics; limits
 * themselves never depend on this table.
 */
const FLUSH_MS = 15_000;
const MAX_PENDING = 2000;

interface PendingRow {
  bucket: string;
  identity: string;
  window_start: string;
  requests: number;
  limited: number;
  limit_value: number;
}

let pending = new Map<string, PendingRow>();
let timer: ReturnType<typeof setTimeout> | null = null;

function serviceClient() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!key || !url) return null;
  return createSupabaseClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export function recordRateLimitHit(input: {
  bucket: string;
  identity: string;
  ok: boolean;
  limit: number;
}): void {
  const windowStart = new Date();
  windowStart.setMinutes(0, 0, 0);
  const window_start = windowStart.toISOString();
  const key = JSON.stringify([input.bucket, input.identity, window_start]);

  const row = pending.get(key) ?? {
    bucket: input.bucket, identity: input.identity, window_start, requests: 0, limited: 0, limit_value: input.limit,
  };
  row.requests += 1;
  if (!input.ok) row.limited += 1;
  row.limit_value = input.limit;
  pending.set(key, row);

  if (pending.size >= MAX_PENDING) {
    void flushRateLimitHits();
  } else if (!timer) {
    timer = setTimeout(() => void flushRateLimitHits(), FLUSH_MS);
    // Never keep a process alive just to write statistics.
    timer.unref?.();
  }
}

/** Write everything counted so far. Never throws. */
export async function flushRateLimitHits(): Promise<void> {
  if (timer) clearTimeout(timer);
  timer = null;
  if (pending.size === 0) return;
  const rows = [...pending.values()];
  pending = new Map();
  try {
    const sb = serviceClient();
    if (!sb) return;
    const { error } = await sb.rpc('record_rate_limit_hits', { p_rows: rows });
    if (error) console.error('[rate-limit-log] failed to record hits:', error.message);
  } catch (err) {
    console.error('[rate-limit-log] exception while recording hits:', err);
  }
}
