import { createClient } from '@supabase/supabase-js';
import { logger } from '../logger';
import { runWatchdog } from './run';

const EVERY_MS = 60_000;

/**
 * Check for trouble every minute from inside the running server, like the email
 * ticker. If this stops, Azure notices the missing `[watchdog] ok` line.
 */
export function startWatchdogTicker(): void {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return;
  const sb = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  let running = false;
  setInterval(async () => {
    if (running) return;
    running = true;
    try {
      await runWatchdog(sb);
    } catch (err) {
      logger.error('[watchdog] failed', { err });
    } finally {
      running = false;
    }
  }, EVERY_MS).unref();
}
