import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { CreatorProfile, creatorMetadata } from './creator-profile';
import { BusinessProfile } from './business-profile';
import { loadPublicCreator, usernameTaken } from '@/lib/public-profile/load-public-creator';

/**
 * The single public profile route: /<username>.
 *
 * Creators and businesses used to live at /c/<username> and /b/<username>. The
 * prefix carried no information a visitor needed — usernames are already unique
 * across BOTH tables (migration 021's is_username_globally_taken enforces one
 * shared namespace), so the type can simply be looked up. /c and /b now
 * permanently redirect here so links already in the wild — including the
 * profile links creators have pasted into their Instagram bios for ownership
 * verification — keep resolving.
 *
 * Collisions with real routes are not a concern: /login, /signup, /dashboard
 * and friends are static segments, and Next.js matches those before a dynamic
 * one. RESERVED_USERNAMES in packages/core blocks the rest, and the username
 * rules (3-30 chars, ^[a-z0-9_]+$) already make every hyphenated route name
 * (reset-password, ui-preview) and every short one (b, c, vf) unregisterable.
 */

const RESERVED_ROUTES = new Set([
  'early-access',
  'login',
  'signup',
  'dashboard',
  'dashboard-discover-disabled',
  'api',
  'terms',
  'privacy',
  'refunds',
  'reset-password',
  'delete-account',
  'influnet',
  'checkout',
  'pay',
  'vf',
  'b',
  'c',
  'app',
  'r',
  'ui-preview',
]);

function isValidUsername(uname: string): boolean {
  return /^[a-zA-Z0-9_]{3,30}$/.test(uname);
}

/**
 * Is this username a creator?
 *
 * get_public_influencer is SECURITY DEFINER, so it answers for anonymous
 * visitors — which is what makes it usable as the discriminator here. A miss
 * falls through to the business page, which does its own eligibility check and
 * 404s for a visitor who may not see it (business profiles are private).
 */
async function isCreator(username: string, live = false): Promise<boolean> {
  return isValidUsername(username) && (await loadPublicCreator(username, live)) !== null;
}

/**
 * Does ANY account hold this username?
 *
 * Needed because the business branch redirects anonymous visitors to /login,
 * so without this a typo'd URL would send a logged-out visitor to a sign-in
 * page instead of a 404 — masking real 404s behind a login prompt, which is
 * the exact failure the middleware was rewritten to stop doing.
 *
 * check_username_available is the signup availability RPC and is already
 * granted to anon, so this leaks nothing that /signup does not: "taken or
 * not" is public either way. It deliberately does NOT reveal which KIND of
 * account holds it — a private business still 404s from the page itself.
 */
async function usernameExists(username: string): Promise<boolean> {
  return isValidUsername(username) && (await usernameTaken(username));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ username: string }>;
}): Promise<Metadata> {
  const { username } = await params;
  const lower = username.toLowerCase();
  if (RESERVED_ROUTES.has(lower) || !isValidUsername(username)) {
    return { title: 'Not Found | Influnet' };
  }
  if (await isCreator(username)) return creatorMetadata({ params });
  // Business profiles are private, so they get no descriptive metadata: the
  // title must not confirm to an unauthorised visitor that the account exists.
  return { title: 'Profile | Influnet' };
}

export default async function PublicProfilePage({
  params,
  searchParams,
}: {
  params: Promise<{ username: string }>;
  searchParams: Promise<{ mock?: string; app?: string; design?: string; customize?: string; campaign?: string }>;
}) {
  const { username } = await params;
  const lower = username.toLowerCase();
  if (RESERVED_ROUTES.has(lower) || !isValidUsername(username)) {
    notFound();
  }
  // Same `live` flag as CreatorProfile, so the two share one read.
  if (await isCreator(username, (await searchParams)?.app === '1')) {
    return <CreatorProfile params={params} searchParams={searchParams} />;
  }
  // Nobody holds this username — a real 404, not a sign-in prompt.
  if (!(await usernameExists(username))) notFound();
  return <BusinessProfile params={params} searchParams={searchParams} />;
}
