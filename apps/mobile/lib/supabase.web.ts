/**
 * The same exports as supabase.ts, on the website's own sign-in.
 *
 * `createBrowserClient` keeps the session in the cookie apps/web already uses,
 * so signing in on either side signs in both, and the server can see it.
 */
import { createBrowserClient } from '@supabase/ssr';

const sanitize = (val?: string) => (val ?? '').replace(/[\r\n\s]+/g, '');

export const SUPABASE_URL = sanitize(process.env.EXPO_PUBLIC_SUPABASE_URL);
export const SUPABASE_ANON_KEY = sanitize(process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY);
if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
  throw new Error('Missing environment variables. Check the EXPO_PUBLIC_* values of the web build.');
}

/** The API is on the site this page came from. */
export const API_BASE_URL = window.location.origin;

/** The cookie's name, and the library's default, which apps/web also relies on. */
export const AUTH_STORAGE_KEY = `sb-${new URL(SUPABASE_URL).hostname.split('.')[0]}-auth-token`;

export const supabase = createBrowserClient(SUPABASE_URL, SUPABASE_ANON_KEY);

/** A long session is split over several cookies: `<key>.0`, `<key>.1`. */
const authCookies = () =>
  document.cookie
    .split(';')
    .map((c) => c.trim().split('=')[0])
    .filter((name) => name === AUTH_STORAGE_KEY || name.startsWith(`${AUTH_STORAGE_KEY}.`));

export async function clearPersistedAuth(): Promise<void> {
  for (const name of authCookies()) document.cookie = `${name}=; path=/; max-age=0`;
}

export async function hasPersistedAuth(): Promise<boolean> {
  return authCookies().length > 0;
}
