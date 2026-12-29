import { createClient } from '@supabase/supabase-js';
import { flushEmailOutbox } from './outbox';

const EVERY_MS = 60_000;

/**
 * Send waiting mail from inside the running server. GitHub's schedule runs
 * hours late, so it cannot be what a short delay depends on. Replicas are
 * safe: claim_email_outbox() hands each item to one of them.
 */
export function startEmailOutboxTicker(): void {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return;
  const sb = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  let running = false;
  setInterval(async () => {
    if (running) return;
    running = true;
    try {
      await flushEmailOutbox(sb);
    } catch (err) {
      console.error('[email] outbox flush failed:', err);
    } finally {
      running = false;
    }
  }, EVERY_MS).unref();
}
