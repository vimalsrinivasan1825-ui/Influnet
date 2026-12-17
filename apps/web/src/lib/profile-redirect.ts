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
