/**
 * Profile views: every open of a profile counts, signed in or not (migration 229).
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
 * WHAT ELSE A VISIT KEEPS (migration 226)
 * The app or site it came from, phone/tablet/computer, and how many times the
 * page was opened that day. Who a signed-out person IS cannot be known.
 *
 * WHY IT CANNOT FLOOD
 * The browser sends one beacon per page load (crawlers that run no script
 * never do), the table keeps one row per visitor per day with the opens added up
 * on it, the route is rate-limited, and past 20,000 visitors a day
 * record_profile_visit() adds the rest to one shared row. Nothing is logged on success.
 */
import { createHash } from 'node:crypto';
import type { LinkVisitSummary } from '@influnet/core';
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

export type VisitSource =
  | 'instagram' | 'youtube' | 'facebook' | 'twitter' | 'linkedin' | 'threads' | 'whatsapp'
  | 'telegram' | 'snapchat' | 'search' | 'influnet' | 'other' | 'direct';

/**
 * In-app browsers name themselves, and are the surest sign: many apps send no
 * referrer. Threads before Instagram: its browser can mention both.
 */
const APP_UA: [RegExp, VisitSource][] = [
  [/barcelona/i, 'threads'],
  [/instagram/i, 'instagram'],
  [/\bFB(AN|AV|_IAB)\b/, 'facebook'],
  [/linkedinapp/i, 'linkedin'],
  [/snapchat/i, 'snapchat'],
  [/twitter/i, 'twitter'],
  [/whatsapp/i, 'whatsapp'],
  [/telegram/i, 'telegram'],
];

const HOSTS: [RegExp, VisitSource][] = [
  [/(^|\.)threads\.(net|com)$/, 'threads'],
  [/(^|\.)instagram\.com$/, 'instagram'],
  [/(^|\.)(youtube\.com|youtu\.be)$/, 'youtube'],
  [/(^|\.)(facebook\.com|fb\.com|fb\.me|messenger\.com)$/, 'facebook'],
  [/(^|\.)(twitter\.com|x\.com|t\.co)$/, 'twitter'],
  [/(^|\.)(linkedin\.com|lnkd\.in)$/, 'linkedin'],
  [/(^|\.)(whatsapp\.com|wa\.me)$/, 'whatsapp'],
  [/(^|\.)(telegram\.org|telegram\.me|t\.me)$/, 'telegram'],
  [/(^|\.)snapchat\.com$/, 'snapchat'],
  [/(^|\.)influnet\.io$/, 'influnet'],
  [/^(www\.)?(google\.[a-z.]+|bing\.com|duckduckgo\.com|search\.yahoo\.com)$/, 'search'],
];

/** Android apps arrive as android-app://com.instagram.android, not as a site. */
const PACKAGES: [RegExp, VisitSource][] = [
  [/instagram\.barcelona/, 'threads'],
  [/instagram/, 'instagram'],
  [/youtube/, 'youtube'],
  [/facebook/, 'facebook'],
  [/twitter/, 'twitter'],
  [/linkedin/, 'linkedin'],
  [/whatsapp/, 'whatsapp'],
  [/telegram/, 'telegram'],
  [/snapchat/, 'snapchat'],
  [/googlequicksearchbox/, 'search'],
];

/** Where a visit came from. 'direct': no app or site said, as when a link is typed or pasted. */
export function visitSource(ua: string | null, referrer: unknown): VisitSource {
  const app = APP_UA.find(([re]) => re.test(ua ?? ''));
  if (app) return app[1];
  if (typeof referrer !== 'string' || !referrer) return 'direct';
  let url: URL;
  try {
    url = new URL(referrer.slice(0, 500));
  } catch {
    return 'direct';
  }
  const host = url.hostname.toLowerCase();
  if (url.protocol === 'android-app:') return PACKAGES.find(([re]) => re.test(host))?.[1] ?? 'other';
  return HOSTS.find(([re]) => re.test(host))?.[1] ?? 'other';
}

export type VisitDevice = 'phone' | 'tablet' | 'computer';

export function visitDevice(ua: string | null): VisitDevice {
  const s = ua ?? '';
  if (/ipad|tablet|android(?!.*mobile)/i.test(s)) return 'tablet';
  return /iphone|ipod|android|mobile/i.test(s) ? 'phone' : 'computer';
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
  source?: VisitSource;
  device?: VisitDevice;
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
    p_source: opts.source ?? null,
    p_device: opts.device ?? null,
  });
  if (error) {
    // PGRST202 = function missing, i.e. migration 226 not applied yet.
    logger.warn('profile-visit: not recorded (non-fatal)', { error: error.message });
    return false;
  }
  return data === true;
}

/** The caller's own link visits. Null means "could not be read", which is not zero. */
export async function getOwnLinkVisits(supabase: any, days = 30): Promise<LinkVisitSummary | null> {
  const { data, error } = await supabase.rpc('get_own_link_visits', { p_days: days });
  return error || !data ? null : (data as LinkVisitSummary);
}
