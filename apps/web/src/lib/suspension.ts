/**
 * Who is suspended (migration 268), for the server.
 *
 * The database already refuses a suspended login's writes; this is what turns
 * that into one clear message, and keeps our mail from reaching them. The whole
 * list is small, so it is read once and kept for half a minute per replica. An
 * end date needs nothing to run: it is compared on every question.
 */
import { logger } from './logger';
import { serviceRoleClient } from './supabase/service';

interface Held {
  user_id: string | null;
  email: string | null;
  ends_at: string | null;
}

const TTL_MS = 30_000;
let kept: { at: number; rows: Held[] } | null = null;
let reading: Promise<Held[]> | null = null;

async function read(): Promise<Held[]> {
  const admin = serviceRoleClient();
  if (!admin) return [];
  try {
    const { data, error } = await (admin as any)
      .from('account_suspensions')
      .select('user_id, email, ends_at')
      .is('lifted_at', null);
    if (error) throw new Error(error.message);
    kept = { at: Date.now(), rows: Array.isArray(data) ? data : [] };
  } catch (err) {
    // Keep the last good list and try again soon. The database still refuses.
    logger.warn('suspensions could not be read', { error: String(err) });
    kept = { at: Date.now() - TTL_MS + 5_000, rows: kept?.rows ?? [] };
  }
  return kept.rows;
}

async function current(): Promise<Held[]> {
  const now = Date.now();
  let rows = kept && now - kept.at < TTL_MS ? kept.rows : null;
  if (!rows) {
    reading ??= read().finally(() => { reading = null; });
    rows = await reading;
  }
  return rows.filter((r) => !r.ends_at || Date.parse(r.ends_at) > now);
}

/** After suspending or lifting, so this replica knows at once. */
export function bustSuspensions(): void {
  kept = null;
}

export async function suspensionFor(userId: string): Promise<{ endsAt: string | null } | null> {
  const row = (await current()).find((r) => r.user_id === userId);
  return row ? { endsAt: row.ends_at } : null;
}

export async function isSuspendedEmail(email: string): Promise<boolean> {
  const wanted = email.trim().toLowerCase();
  return (await current()).some((r) => r.email === wanted);
}

export const SUSPENDED_CODE = 'account_suspended';

export function suspendedMessage(endsAt: string | null): string {
  const until = endsAt
    ? ` until ${new Date(endsAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' })}`
    : '';
  return `Your Influnet account is suspended${until}. Write to support@influnet.io if you think this is a mistake.`;
}
