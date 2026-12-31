/**
 * The app's single API client, pointed at the deployed web app's /api/* routes.
 *
 * Mobile deliberately does NOT query Postgres directly. Every rule that makes
 * the product safe — RLS, the PII column lockdown, rate limits, admin gating,
 * audit logging — lives in those route handlers, and a second client reaching
 * past them would be a second place to get it wrong.
 */
import { Alert, Platform } from 'react-native';
import { createApiClient, createEndpoints } from '@influnet/api';
import { API_BASE_URL, supabase } from './supabase';
import { appVersion } from './build-info';
import { clientBuildLabel } from './client-build';
import { inCollabFrame } from './collab-frame';
import { noteWrite } from './fetch-cache';

type UnauthorizedHandler = (token: string, reason?: { code?: string; error?: string }) => void;

let onUnauthorizedHandler: UnauthorizedHandler | null = null;

/**
 * Registered by the root layout so a 401 anywhere bounces to sign-in.
 *
 * The handler is given the access token the rejected request carried, so it can
 * confirm the 401 belongs to the session that is live *now* before signing
 * anyone out. See the note in app/_layout.tsx.
 */
export function setUnauthorizedHandler(fn: UnauthorizedHandler | null) {
  onUnauthorizedHandler = fn;
}

// Said once per launch: every screen's requests are refused alike.
let toldSuspended = false;

const client = createApiClient({
  baseUrl: API_BASE_URL,
  getToken: async () => {
    const { data } = await supabase.auth.getSession();
    return data.session?.access_token ?? null;
  },
  onUnauthorized: (token, reason) => onUnauthorizedHandler?.(token, reason),
  onSuspended: (message) => {
    if (toldSuspended) return;
    toldSuspended = true;
    Alert.alert('Account suspended', message);
  },
  // Analytics label for the admin's platform / app-version split (152).
  clientLabel: `${Platform.OS}/${appVersion() ?? 'unknown'}`,
  // The store build and update this phone runs, for the admin's user page (250).
  clientBuild: clientBuildLabel(),
  // Every write marks the saved screens out of date (lib/fetch-cache.ts).
  onWrite: noteWrite,
});

// The console's preview shows made-up data and asks the server nothing.
const silent = async () => ({ ok: false, status: 0, data: null, error: 'Preview' });
export const api: typeof client = inCollabFrame()
  ? { request: silent, get: silent, getSlow: silent, postSlow: silent, post: silent, patch: silent, put: silent, del: silent }
  : client;

export const endpoints = createEndpoints(api);
