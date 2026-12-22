/**
 * Profile views: one per visitor per profile per day, signed in or not.
 *
 * profile_views (migration 012/199) only ever counted signed-in viewers, but a
 * creator's Influnet page is the link in their bio, and most people who open
 * it are logged out. This is the count the admin console shows as "Profile
 * views" (migration 205, profile_visits).
 *
 * WHO IS A VISITOR
 * Signed in: their user id. Signed out: a random id the browser keeps in
 * localStorage, hashed here with a server-side salt and the day, so the stored
 * key rotates daily and cannot be turned back into anything. The IP address
 * cannot be used: influnet.io shows profiles by proxying the app, so every
 * signed-out visitor arrives from the marketing site's address.
 *
 * WHY IT CANNOT FLOOD
 * The browser sends one beacon after the page loads (crawlers that run no
 * script never do), the table keeps one row per visitor per day, the route is
 * rate-limited, and record_profile_visit() refuses past 5,000 rows per profile
 * per day. Nothing is logged on success.
 */
import { createHash } from 'node:crypto';
import { crossesTestBoundary } from '@/lib/test-accounts';
import { createClient } from '@supabase/supabase-js';
import { logger } from './logger';

/** A browser's own id: what the client sends. Loose on purpose: it only has to be stable. */
export function isVisitorId(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{16,64}$/.test(value);
}

/** Known crawlers and link-preview fetchers that do run scripts. */
const BOT_UA = /bot|crawl|spider|slurp|preview|facebookexternalhit|headless|lighthouse|pingdom|uptime/i;

export function isBotUserAgent(ua: string | null): boolean {
  return !ua || BOT_UA.test(ua);
}

function anonKey(visitorId: string): string {
  const salt =
    process.env.PROFILE_REACH_SALT || process.env.SUPABASE_SERVICE_ROLE_KEY || 'influnet-reach';
  const day = new Date().toISOString().slice(0, 10);
  return `anon:${createHash('sha256').update(`${salt}:visit:${day}:${visitorId}`).digest('hex').slice(0, 32)}`;
}

/** Record one visit. Never throws: a counter is not worth a broken page. */
export async function recordProfileVisit(opts: {
  profileUserId: string;
  /** Null for a signed-out visitor. */
  viewerUserId: string | null;
  /** The browser's own id, used only when signed out. */
  visitorId: string | null;
}): Promise<boolean> {
  if (opts.viewerUserId && opts.viewerUserId === opts.profileUserId) return false;
  // A test account's visit is not counted on a real profile (migration 212),
  // and a real visit to a test profile is not worth counting either.
  if (opts.viewerUserId && (await crossesTestBoundary(opts.viewerUserId, opts.profileUserId))) return false;
  const key = opts.viewerUserId ?? (opts.visitorId ? anonKey(opts.visitorId) : null);
  if (!key) return false;

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return false;

  const admin = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await admin.rpc('record_profile_visit', {
    p_profile_user_id: opts.profileUserId,
    p_visitor_key: key,
    p_visitor_user_id: opts.viewerUserId,
  });
  if (error) {
    // PGRST202 = function missing, i.e. migration 205 not applied yet.
    logger.warn('profile-visit: not recorded (non-fatal)', { error: error.message });
    return false;
  }
  return data === true;
}
