/**
 * Send a visitor who opens an old staging.influnet.io/<username> link to
 * influnet.io/<username>.
 *
 * influnet.io shows that page by fetching it from this app, so the fetch must
 * never be sent back or the two sites loop. It is marked twice: the marketing
 * site adds `_via=site`, and it does not arrive on the live app's host.
 *
 * Signed-in visitors stay: their session is for this host only, and a brand
 * viewing a creator (or any business profile) needs it. So does the mobile app's
 * embedded page (`?app=1`).
 */
import { LIVE_APP_HOST, PROFILE_SITE_ORIGIN } from '@influnet/core';

// Single-segment addresses that are pages, not usernames.
const PAGES = new Set([
  'api', 'app', 'business', 'checkout', 'creators', 'dashboard', 'influnet', 'join',
  'legal', 'login', 'privacy', 'refunds', 'signup', 'terms',
]);

export function profileSiteRedirect(req: {
  url: URL;
  method: string;
  /** The host the visitor asked for (x-forwarded-host / host). */
  host: string | null;
  cookieNames: string[];
  /** Next's own client-side page fetch, which cannot follow another origin. */
  isRsc: boolean;
}): URL | null {
  if (req.method !== 'GET' && req.method !== 'HEAD') return null;
  if (req.host?.trim().toLowerCase().replace(/:443$/, '') !== LIVE_APP_HOST) return null;
  const params = req.url.searchParams;
  if (req.isRsc || params.has('_via') || params.has('app') || params.has('_rsc')) return null;
  if (req.cookieNames.some((n) => /^sb-.+-auth-token/.test(n))) return null;

  const match = /^\/(?:c\/)?([a-z0-9_]{3,30})\/?$/i.exec(req.url.pathname);
  const username = match?.[1]?.toLowerCase();
  if (!username || PAGES.has(username)) return null;

  const target = new URL(`/${username}`, PROFILE_SITE_ORIGIN);
  target.search = req.url.search;
  return target;
}

/**
 * The same move for a SIGNED-IN visitor to a creator profile, decided by the
 * page (it knows the profile is a creator's; business profiles need a session
 * and would loop through /login, so they never call this).
 *
 * Only a link opened from outside the app moves: WhatsApp, a bookmark, the
 * address bar. A visitor who got here from inside the app (the Referer is the
 * live app) stays signed in, so a brand keeps Send request and the creator's
 * "who viewed you" still records them. The mobile embed and the design editor
 * stay too.
 */
export function signedInProfileRedirect(req: {
  username: string;
  host: string | null;
  referer: string | null;
  params: Record<string, string | string[] | undefined>;
}): string | null {
  if (req.host?.trim().toLowerCase().replace(/:443$/, '') !== LIVE_APP_HOST) return null;
  for (const k of ['_via', 'app', 'design', 'customize', 'mock']) {
    if (req.params[k] !== undefined) return null;
  }
  if (req.referer) {
    try {
      if (new URL(req.referer).hostname.toLowerCase() === LIVE_APP_HOST) return null;
    } catch {
      /* unreadable referer: treat as outside */
    }
  }
  return `${PROFILE_SITE_ORIGIN}/${req.username.toLowerCase()}`;
}
