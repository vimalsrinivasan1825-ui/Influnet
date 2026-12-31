'use client';

import { createClient } from '@/lib/supabase/client';
import { clearSavedChats } from '@/lib/chat-store';
import { removeWebActive } from '@/lib/web-accounts';
import { captureBrowserError } from '@/lib/observability-client';

// Single source of truth for the API bearer token: the live Supabase session.
// Never read tokens from localStorage — cached copies go stale after refresh
// and are exposed to any XSS.
export async function getAuthToken(): Promise<string | null> {
  const sb = createClient();
  const { data: { session } } = await sb.auth.getSession();
  return session?.access_token ?? null;
}

let leaving = false;
async function leaveEndedSession(token: string, code: string) {
  // Many requests fail together; only the first acts. A late answer for a
  // session that was already replaced by a new sign-in here is ignored.
  if (leaving || typeof window === 'undefined' || token !== (await getAuthToken()) || leaving) return;
  leaving = true;
  try {
    // Local only: the server side is already gone, and a global sign-out would
    // end the login that is meant to stay.
    await createClient().auth.signOut({ scope: 'local' });
  } finally {
    await clearSavedChats();
    removeWebActive();
    localStorage.removeItem('influnet_user');
    const why = code === 'session_removed' ? 'removed' : code === 'account_suspended' ? 'suspended' : 'replaced';
    window.location.assign(`/login?ended=${why}`);
  }
}

// fetch() wrapper for /api/* calls: injects the bearer token and parses JSON
// safely (never throws "Unexpected end of JSON input" on empty error bodies).
export async function apiFetch<T = any>(
  path: string,
  options: RequestInit = {}
): Promise<{
  ok: boolean;
  status: number;
  data: T | null;
  error: string | null;
  /** Why the server refused, for code to act on ("mfa_required"). `data` is null on a refusal. */
  code: string | null;
  /** Correlation id from middleware. Present on every response; the thing to
   *  quote when reporting a failure — it maps to a log line and a Sentry event. */
  requestId: string | null;
}> {
  const token = await getAuthToken();
  const headers: Record<string, string> = {
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  if (options.body && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
  // Analytics label only (daily activity by platform, migration 152).
  if (!headers['X-Influnet-Client']) headers['X-Influnet-Client'] = 'web';

  const res = await fetch(path, { ...options, headers });
  const requestId = res.headers.get('x-request-id');

  let data: any = null;
  try {
    data = await res.json();
  } catch {
    // empty or non-JSON body — leave data null
  }

  // This browser's login was ended by a newer one, or from the account's own
  // device list. Nothing on this page can work any more, so say why and leave.
  if (res.status === 401 && token && (data?.code === 'session_replaced' || data?.code === 'session_removed')) {
    void leaveEndedSession(token, data.code);
  }

  // Suspended by the team (269): say so on the way out.
  if (res.status === 403 && token && data?.code === 'account_suspended') {
    void leaveEndedSession(token, data.code);
  }

  // A 5xx is a server fault the user cannot act on and nobody would otherwise
  // hear about — the server logs it, but only if the request reached a handler.
  // Reporting from the browser covers the gap and carries the request id, so
  // the Sentry event and the server log line can be lined up.
  if (!res.ok && res.status >= 500) {
    captureBrowserError(
      new Error(`API ${res.status} on ${path}: ${data?.error ?? 'no body'}`),
      { kind: 'api-5xx', status: res.status, path, requestId },
    );
  }

  return {
    ok: res.ok,
    status: res.status,
    data: res.ok ? (data as T) : null,
    error: res.ok ? null : data?.error || `Request failed (${res.status})`,
    code: res.ok ? null : (data?.code ?? null),
    requestId,
  };
}
