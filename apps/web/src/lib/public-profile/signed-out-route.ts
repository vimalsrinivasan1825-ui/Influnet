/**
 * Which requests get the prerendered profile (app/public-profile/[username]).
 *
 * Only a plain page load by someone with no login. A login cookie, the mobile
 * app's embed, the design preview and Next's own client-side fetches all need
 * the live page.
 */

/**
 * Single-segment addresses that are pages, not usernames. A page missing from
 * here would be looked up as a profile and answer 404 to signed-out visitors, so
 * tests/unit/signed-out-route.test.ts compares this with the app directory.
 */
export const NOT_USERNAMES: ReadonlySet<string> = new Set([
  'api', 'app', 'business', 'checkout', 'pay', 'creators', 'dashboard', 'influnet', 'join',
  'legal', 'login', 'privacy', 'refunds', 'signup', 'terms',
]);

const LIVE_ONLY_PARAMS = ['app', 'design', 'customize', 'mock', '_rsc'];

export const SIGNED_OUT_PREFIX = '/public-profile';

export function signedOutProfilePath(req: {
  url: URL;
  method: string;
  cookieNames: string[];
  isRsc: boolean;
}): string | null {
  if (req.method !== 'GET' && req.method !== 'HEAD') return null;
  if (req.isRsc) return null;
  if (LIVE_ONLY_PARAMS.some((p) => req.url.searchParams.has(p))) return null;
  // Any part of a login, including the chunks a large session is split into.
  if (req.cookieNames.some((n) => /^sb-.+-auth-token/.test(n))) return null;
  const username = /^\/([a-z0-9_]{3,30})\/?$/i.exec(req.url.pathname)?.[1]?.toLowerCase();
  if (!username || NOT_USERNAMES.has(username)) return null;
  return `${SIGNED_OUT_PREFIX}/${username}`;
}
