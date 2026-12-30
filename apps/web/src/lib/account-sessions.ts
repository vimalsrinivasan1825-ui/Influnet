import type { SupabaseClient } from '@supabase/supabase-js';
import { logger } from './logger';
import { serviceRoleClient } from './supabase/service';

/**
 * One phone and one browser per account (migration 210).
 *
 * withAuth() reports each live session once every few minutes. The database
 * decides everything: which session it is (from the signed token), what the
 * account's limit is, and which older login to end. This file only carries the
 * question and turns "ended" into words.
 *
 * If the question cannot be asked (database behind 210, or briefly down) the
 * request goes through: this is a plan limit, not a security check, and failing
 * closed would sign every customer out at once.
 */

export type EndReason = 'replaced' | 'removed' | 'signed_out';

const RECHECK_MS = 5 * 60_000;
const RETRY_MS = 60_000;
const okUntil = new Map<string, number>();

/** Claims of a bearer token WITHOUT checking its signature. */
function readClaims(authorization: string | null): { sessionId: string; userId: string } | null {
  try {
    const payload = authorization?.replace(/^Bearer\s+/i, '').split('.')[1];
    if (!payload) return null;
    const c = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return typeof c.session_id === 'string' && typeof c.sub === 'string'
      ? { sessionId: c.session_id, userId: c.sub }
      : null;
  } catch {
    return null;
  }
}

/** "Chrome on Mac", "Android app". Only ever a label for the owner to recognise. */
export function deviceName(platform: string, ua: string | null): string | null {
  if (platform === 'ios') return 'iPhone app';
  if (platform === 'android') return 'Android app';
  if (platform !== 'web' || !ua) return null;
  const browser = /Edg\//.test(ua) ? 'Edge'
    : /OPR\//.test(ua) ? 'Opera'
    : /SamsungBrowser/.test(ua) ? 'Samsung Internet'
    : /Firefox\/|FxiOS/.test(ua) ? 'Firefox'
    : /Chrome\/|CriOS/.test(ua) ? 'Chrome'
    : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  const system = /iPhone/.test(ua) ? 'iPhone'
    : /iPad/.test(ua) ? 'iPad'
    : /Android/.test(ua) ? 'Android'
    : /Mac OS X/.test(ua) ? 'Mac'
    : /Windows/.test(ua) ? 'Windows'
    : /CrOS/.test(ua) ? 'Chromebook'
    : /Linux/.test(ua) ? 'Linux' : null;
  return system ? `${browser} on ${system}` : browser;
}

/** Why the caller's session may not continue, or null when it may. */
export async function claimSession(
  supabase: SupabaseClient,
  req: Request,
  client: { platform: string; version: string | null },
): Promise<EndReason | null> {
  const claims = readClaims(req.headers.get('Authorization'));
  if (!claims) return null;
  const now = Date.now();
  if ((okUntil.get(claims.sessionId) ?? 0) > now) return null;

  let retryIn = RECHECK_MS;
  try {
    const { data, error } = await (supabase.rpc as any)('claim_account_session', {
      p_platform: client.platform,
      p_version: client.version,
      p_device: deviceName(client.platform, req.headers.get('user-agent')),
    });
    if (error) {
      logger.warn('account session could not be checked', { error: error.message });
      retryIn = RETRY_MS;
    } else if (data && data.ok === false) {
      return (data.reason as EndReason) ?? 'signed_out';
    }
  } catch (err) {
    logger.warn('account session could not be checked', { error: String(err) });
    retryIn = RETRY_MS;
  }
  if (okUntil.size > 5000) okUntil.clear();
  okUntil.set(claims.sessionId, now + retryIn);
  return null;
}

// ── Which build and update a phone runs (migration 250) ──────────────────────
export interface ClientBuild {
  version: string | null;
  build: string | null;
  os: string | null;
  update: string | null;
  updatedAt: string | null;
  codeBuiltAt: string | null;
}

/** Reads `X-Influnet-Build` (apps/mobile/lib/client-build.ts). Bad parts become null. */
export function parseBuildHeader(raw: string | null): ClientBuild | null {
  if (!raw || raw.length > 400) return null;
  const q = new URLSearchParams(raw);
  const word = (key: string, max: number) => {
    const v = q.get(key)?.trim();
    return v && v.length <= max && /^[0-9A-Za-z.\-+ ]+$/.test(v) ? v : null;
  };
  const time = (key: string) => {
    const at = Date.parse(q.get(key) ?? '');
    return Number.isNaN(at) ? null : new Date(at).toISOString();
  };
  const id = q.get('u') ?? '';
  const build: ClientBuild = {
    version: word('v', 32),
    build: word('b', 16),
    os: word('os', 32),
    update: /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id) ? id.toLowerCase() : null,
    updatedAt: time('ut'),
    codeBuiltAt: time('c'),
  };
  return build.version || build.build ? build : null;
}

const RENOTE_MS = 6 * 60 * 60_000;
const noted = new Map<string, { raw: string; until: number }>();

/**
 * Saves what the phone says it runs: once when it changes, then a few times a
 * day. Call after claimSession(), which makes the row. Never throws and never
 * holds a request up.
 */
export async function noteBuild(supabase: SupabaseClient, req: Request): Promise<void> {
  const raw = req.headers.get('x-influnet-build');
  const build = parseBuildHeader(raw);
  const claims = build && readClaims(req.headers.get('Authorization'));
  if (!raw || !build || !claims) return;
  const now = Date.now();
  const last = noted.get(claims.sessionId);
  if (last && last.raw === raw && last.until > now) return;
  if (noted.size > 5000) noted.clear();
  // Written before asking, so a burst of requests asks once.
  noted.set(claims.sessionId, { raw, until: now + RETRY_MS });
  try {
    const { data, error } = await (supabase.rpc as any)('note_session_build', {
      p_version: build.version,
      p_build: build.build,
      p_os: build.os,
      p_update: build.update,
      p_updated_at: build.updatedAt,
      p_code_built: build.codeBuiltAt,
    });
    if (error) logger.warn('app build could not be saved', { error: error.message });
    else if (data === true) noted.set(claims.sessionId, { raw, until: now + RENOTE_MS });
  } catch (err) {
    logger.warn('app build could not be saved', { error: String(err) });
  }
}

/** For a token auth has already refused: did WE end that session, and why? */
export async function endedReason(req: Request): Promise<EndReason | null> {
  const claims = readClaims(req.headers.get('Authorization'));
  const admin = claims && serviceRoleClient();
  if (!claims || !admin) return null;
  try {
    const { data } = await (admin.rpc as any)('account_session_end_reason', {
      p_session: claims.sessionId,
      p_user: claims.userId,
    });
    return (data as EndReason | null) ?? null;
  } catch {
    return null;
  }
}

/** The 401 body. Clients key on `code`; `error` is ready to show. */
export function endedBody(reason: EndReason | null): { error: string; code?: string } {
  if (reason === 'replaced') {
    return {
      code: 'session_replaced',
      error: 'You were signed out because your account was opened on another device. Sign in again to use it here.',
    };
  }
  if (reason === 'removed') {
    return { code: 'session_removed', error: 'This device was signed out from your account settings.' };
  }
  return { error: 'Unauthorized' };
}
