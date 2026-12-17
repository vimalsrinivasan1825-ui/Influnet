/**
 * The address people are given for a public profile.
 *
 * The live app runs on staging.influnet.io, but profiles are shared as
 * influnet.io/<username>: the marketing site shows that page from the app
 * (apps/landing/next.config.ts). Every other origin (dev, localhost, a preview)
 * shares its own address, so testing never hands out a live link.
 */
export const LIVE_APP_HOST = 'staging.influnet.io';
export const PROFILE_SITE_ORIGIN = 'https://influnet.io';

export function profileOrigin(appOrigin: string): string {
  // A loop, not /\/+$/, which CodeQL flags as slow on a long run of slashes.
  let origin = appOrigin;
  while (origin.endsWith('/')) origin = origin.slice(0, -1);
  return origin.toLowerCase() === `https://${LIVE_APP_HOST}` ? PROFILE_SITE_ORIGIN : origin;
}
