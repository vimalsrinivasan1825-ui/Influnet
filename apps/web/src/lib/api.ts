import { bustAdminCache } from '@/lib/admin-cache';
import { NextResponse } from 'next/server';
import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import type { SupabaseClient, User } from '@supabase/supabase-js';
import type { Database, UserRole } from '@/types';
import { logger } from './logger';
import { captureException } from './observability';
import { claimSession, endedBody, endedReason, noteBuild } from './account-sessions';
import { SUSPENDED_CODE, suspendedMessage, suspensionFor } from './suspension';
import { localHit } from './local-limit';
import { createTtlCache } from './ttl-cache';
import { serviceRoleClient } from './supabase/service';
import { countAdminVisit, countRequest } from './traffic-log';
import {
  ADMIN_MODULES,
  ADMIN_MODULE_KEYS,
  SUPER_ACCESS,
  allows,
  levelFor,
  redactHidden,
  requiredLevel,
  sectionForApiPath,
  type AdminAccess,
  type AdminLevel,
} from './admin-access';
import { DOOR_MESSAGES, readDoor, type Door, type DoorProblem } from './owner-door';
import { isConsoleOwner, isOwnerApi, withoutOwner, type OwnerIdentity } from './admin-owner';

/**
 * Is this "error" actually an HTML page from something in front of the database?
 *
 * Supabase sits behind Cloudflare. When its WAF blocks a request — which the
 * 2026-08-08 audit triggered simply by putting `../../etc/passwd` in a project
 * title — the client receives an HTML block page where it expects JSON, and the
 * whole document ended up in `error.message`. That produced a 500 plus a log
 * entry containing a full web page.
 *
 * The input case is a curiosity; the reason this matters is that ANY upstream
 * incident (a Cloudflare error page, a Supabase status page, a proxy timeout
 * page) fails the same way. An upstream being unavailable is not a bug in this
 * application, and reporting it as one buries real faults in Sentry.
 */
function looksLikeUpstreamHtml(error: any): boolean {
  const msg = typeof error?.message === 'string' ? error.message : '';
  return /^\s*<(!doctype|html)\b/i.test(msg);
}

/** What an address that does not exist answers, and one this person must not know of. */
export const adminNotFound = () => jsonError(404, 'Not found');

export function jsonError(status: number, publicMessage: string, error?: any) {
  // An HTML body from upstream is an availability problem, not a server fault
  // in this code. Re-label it so the caller gets an honest status and the log
  // gets one line instead of an entire page.
  if (status >= 500 && looksLikeUpstreamHtml(error)) {
    const title = String(error.message).match(/<title>([^<]{0,120})<\/title>/i)?.[1]?.trim();
    logger.error('upstream returned an HTML error page (WAF block or provider incident)', {
      status: 503,
      upstreamTitle: title ?? 'unknown',
    });
    return NextResponse.json(
      { error: 'That request was blocked or the service is temporarily unavailable. Please try again.' },
      { status: 503 },
    );
  }

  if (status >= 500) countRequest('server_error');
  // 5xx are server faults (error); 4xx are expected client errors (warn).
  const level = status >= 500 ? 'error' : 'warn';
  logger[level](publicMessage, { status, ...(error != null ? { err: error } : {}) });
  // Report server faults to Sentry (no-op unless a DSN is configured).
  if (status >= 500) {
    captureException(error ?? new Error(publicMessage), { tags: { status }, extra: { publicMessage } });
  }
  return NextResponse.json({ error: publicMessage }, { status });
}

/**
 * Assurance level of an already-verified access token.
 *
 * Supabase puts `aal` ("aal1" = password only, "aal2" = a second factor was
 * used) in the JWT. Only ever call this on a token withAuth() has already
 * validated — this reads the payload without verifying the signature, so on its
 * own it proves nothing.
 */
function tokenAal(req: Request): string | null {
  try {
    const raw = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '');
    const payload = raw?.split('.')[1];
    if (!payload) return null;
    const json = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return typeof json.aal === 'string' ? json.aal : null;
  } catch {
    return null;
  }
}

/** When this sign-in last used the authenticator app, in seconds, or 0. Same caveat as tokenAal. */
export function secondFactorAt(req: Request): number {
  if (tokenAal(req) !== 'aal2') return 0;
  const { amr } = unverifiedClaims(req.headers.get('Authorization') ?? '') as { amr?: { method?: string; timestamp?: number }[] };
  return Math.max(0, ...(Array.isArray(amr) ? amr : []).filter((a) => a.method === 'totp').map((a) => Number(a.timestamp) || 0));
}

export type AdminMfaProblem = 'mfa_required' | 'mfa_enroll_required';

export const ADMIN_MFA_MESSAGES: Record<AdminMfaProblem, string> = {
  mfa_required: 'Enter the code from your authenticator app to open the admin console.',
  mfa_enroll_required: 'The admin console requires two-factor authentication. Set up an authenticator app to continue.',
};

/** True when the user has finished enrolling at least one second factor. */
export function hasVerifiedFactor(user: Pick<User, 'factors'>): boolean {
  return (user.factors ?? []).some((f) => f.status === 'verified');
}

/**
 * Whether an admin request must be refused for its second factor.
 *
 * Two rules, deliberately different:
 *   - An admin who HAS enrolled is always held to it. Otherwise the factor
 *     protects nothing: a stolen password alone would still open the console
 *     through any API call, just not through the login screen.
 *   - An admin who has NOT enrolled is refused only once ADMIN_REQUIRE_MFA is
 *     on. That switch stays an env var on purpose — a console toggle could be
 *     flipped off by exactly the person it is meant to keep out.
 *
 * The answer tells the console which screen to show: a code prompt, or the
 * enrolment flow.
 */
export function adminMfaProblem(input: {
  aal: string | null;
  hasVerifiedFactor: boolean;
  required: boolean;
}): AdminMfaProblem | null {
  if (input.aal === 'aal2') return null;
  if (input.hasVerifiedFactor) return 'mfa_required';
  if (input.required) return 'mfa_enroll_required';
  return null;
}

/**
 * The access of the admin behind a request, set by `withAdmin`. Keyed by the
 * Request object so `adminJson` can hide fields without every route threading
 * the access through by hand.
 */
const accessByRequest = new WeakMap<Request, AdminAccess>();

/** The owner, when somebody else is asking (migration 272). */
const hiddenByRequest = new WeakMap<Request, OwnerIdentity>();

/** The account this admin must not see or be told about, or null. */
export function hiddenAdminFor(req: Request): OwnerIdentity | null {
  return hiddenByRequest.get(req) ?? null;
}

function leaveOutOwner<T>(req: Request, value: T): T {
  const owner = hiddenByRequest.get(req);
  return owner ? withoutOwner(value, owner) : value;
}

export function adminAccessFor(req: Request): AdminAccess | null {
  return accessByRequest.get(req) ?? null;
}

/**
 * A short marker that changes when the text does, for ETags. It protects
 * nothing, so it is a checksum (FNV-1a, two seeds) and not a cryptographic hash.
 */
function changeMarker(text: string): string {
  let a = 0x811c9dc5;
  let b = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ c, 0x5bd1e995);
  }
  return `${text.length.toString(36)}-${(a >>> 0).toString(36)}-${(b >>> 0).toString(36)}`;
}

/**
 * NextResponse.json for /api/admin routes: masks the field groups hidden from
 * the caller (email, phone, money…) before anything leaves the server.
 *
 * Masking happens on the way OUT, never on the data client: a route that reads
 * an email to send a broadcast must still get the real address. Use this for
 * every admin response; `adminRows` does the same for CSV exports.
 */
export function adminJson(req: Request, body: unknown, init?: ResponseInit) {
  const hidden = accessByRequest.get(req)?.hiddenFields ?? [];
  const seen = leaveOutOwner(req, body);
  const safe = hidden.length ? redactHidden(seen, hidden) : seen;
  // An answer to a write: the saved admin reads are out of date.
  if (req.method !== 'GET') bustAdminCache();
  if (req.method !== 'GET' || init) return NextResponse.json(safe, init);
  // A fingerprint of what would be sent. The browser hands it back next time,
  // and if nothing changed it gets an empty 304 and reuses its own copy.
  const text = JSON.stringify(safe);
  const headers = {
    ETag: `"${changeMarker(text)}"`,
    'Cache-Control': 'private, no-cache',
  };
  if (req.headers.get('if-none-match')?.replace(/^W\//, '') === headers.ETag) {
    return new NextResponse(null, { status: 304, headers });
  }
  return new NextResponse(text, { status: 200, headers: { ...headers, 'Content-Type': 'application/json' } });
}

export function adminRows<T>(req: Request, rows: T): T {
  const hidden = accessByRequest.get(req)?.hiddenFields ?? [];
  const seen = leaveOutOwner(req, rows);
  return hidden.length ? redactHidden(seen, hidden) : seen;
}

/**
 * Everything short of the developer sections, at manage — what a non-super
 * admin could do before migration 176. Used ONLY when admin_members does not
 * exist yet (the migration is unapplied on this database), never when the
 * table exists and the row is missing.
 */
const PRE_TEAM_ACCESS: AdminAccess = {
  tier: 'admin',
  permissions: Object.fromEntries(ADMIN_MODULE_KEYS.map((k) => [k, 'manage' as AdminLevel])),
  hiddenFields: [],
};

/**
 * Resolve an admin's team access (migration 176). Read with the service-role
 * client: `authenticated` holds no grant on admin_members or is_super_admin.
 *
 * Returns `disabled` for a member switched off, and `none` for an admin with
 * no member row — both refused. A missing TABLE is different from a missing
 * ROW: the first means the migration has not reached this database, and the
 * console keeps its pre-176 behaviour rather than locking every admin out.
 */
export async function resolveAdminAccess(
  serviceClient: any,
  userId: string,
): Promise<{ status: 'ok'; access: AdminAccess } | { status: 'disabled' | 'none' | 'error' }> {
  if (await isSuperAdmin(serviceClient, userId)) return { status: 'ok', access: SUPER_ACCESS };

  const { data, error } = await serviceClient
    .from('admin_members')
    .select('tier, permissions, hidden_fields, disabled_at')
    .eq('user_id', userId)
    .maybeSingle();

  if (error) {
    const msg = error.message ?? '';
    const tableMissing =
      error.code === 'PGRST205' ||
      error.code === '42P01' ||
      (/admin_members/.test(msg) && /does not exist|schema cache/i.test(msg));
    if (tableMissing) {
      logger.warn('admin_members missing — migration 176 not applied; using pre-team admin access', { userId });
      return { status: 'ok', access: PRE_TEAM_ACCESS };
    }
    logger.error('could not resolve admin access', { userId, err: error });
    return { status: 'error' };
  }
  if (!data) return { status: 'none' };
  if (data.disabled_at) return { status: 'disabled' };

  return {
    status: 'ok',
    access: {
      tier: data.tier === 'staff' ? 'staff' : 'admin',
      permissions: data.permissions ?? {},
      hiddenFields: data.hidden_fields ?? [],
    },
  };
}

// ── Claude, reading through /api/mcp ─────────────────────────────────────────
/**
 * A request made INSIDE the server for a person /api/mcp has already checked
 * (lib/mcp). It lets the MCP reuse the console's read routes, with their
 * masking, without ever holding that person's Supabase token.
 *
 * It cannot come from outside: what matters is that this exact object is in this
 * map, not anything written in the request. Reads only, and emails, phone
 * numbers and devices are always hidden.
 */
const mcpReaders = new WeakMap<Request, User>();
const MCP_ACCESS: AdminAccess = { ...SUPER_ACCESS, isOwner: true, hiddenFields: ['email', 'phone', 'device'] };

export function mcpReadRequest(path: string, user: { id: string; email: string }): Request {
  const req = new Request(new URL(path, 'http://mcp.invalid'));
  mcpReaders.set(req, { ...user, aud: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '' });
  return req;
}

function sectionLabel(key: string): string {
  return ADMIN_MODULES.find((m) => m.key === key)?.label ?? key;
}

// Admin routes: verify the caller's JWT + admin role, then hand back a
// service-role client so admin queries can read columns (email/phone) that
// column-level grants hide from the authenticated role.
//
// Every /api/admin/* request is also placed in a console section
// (lib/admin-access.ts) and refused unless the caller holds that section —
// 'view' for GET, 'manage' for anything else. The owner's technical routes, and a
// route nobody has placed in a section, answer 404 to everyone but the owner.
//
// NOTE: the service-role client has no auth.uid(), so any RPC that guards
// itself with is_admin() must be called with the CALLER's client instead —
// see the PATCH in /api/admin/verifications.
export async function withAdmin(
  req: Request
): Promise<
  | { ok: true; supabase: any; user: User; access: AdminAccess }
  | { ok: false; res: NextResponse }
> {
  const reader = mcpReaders.get(req);
  if (reader) {
    const supabase = serviceRoleClient();
    if (!supabase || req.method !== 'GET') return { ok: false, res: jsonError(403, 'Claude can only read here.') };
    accessByRequest.set(req, MCP_ACCESS);
    return { ok: true, supabase, user: reader, access: MCP_ACCESS };
  }

  const auth = await withAuth(req, { role: 'admin' as UserRole });
  if (!auth.ok) return auth;

  const mfaRefusal = (required: boolean) => {
    const mfa = adminMfaProblem({ aal: tokenAal(req), hasVerifiedFactor: hasVerifiedFactor(auth.user), required });
    return mfa && NextResponse.json({ error: ADMIN_MFA_MESSAGES[mfa], code: mfa }, { status: 403 });
  };
  const early = mfaRefusal(process.env.ADMIN_REQUIRE_MFA === 'true');

  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceKey) {
    return { ok: false, res: jsonError(500, 'Server misconfigured: missing service role key') };
  }

  const supabase = createSupabaseClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    serviceKey,
    { 
      auth: { persistSession: false, autoRefreshToken: false },
      global: {
        fetch: (url, options) => fetch(url, { ...options, cache: 'no-store' }),
      },
    }
  );

  // The owner's second step is the Mac, checked below, so only their request goes on.
  if (early) {
    const who = await consoleOwner(supabase);
    if (who === 'unknown' || who?.id !== auth.user.id) return { ok: false, res: early };
  }

  const readAccess = () => resolveAdminAccess(supabase, auth.user.id);
  const resolved = req.method === 'GET' ? await shareWhileRunning(`access:${auth.user.id}`, readAccess) : await readAccess();
  if (resolved.status === 'disabled') {
    return { ok: false, res: jsonError(403, 'Your team account has been disabled. Ask the person who added you to re-enable it.') };
  }
  if (resolved.status === 'none') {
    return { ok: false, res: jsonError(403, 'Your account has no console access yet. Ask a super admin to add you to the team.') };
  }
  if (resolved.status !== 'ok') {
    return { ok: false, res: jsonError(503, 'Could not check your console access. Please try again.') };
  }
  const owner = await consoleOwner(supabase);
  if (owner === 'unknown') {
    return { ok: false, res: jsonError(503, 'Could not check your console access. Please try again.') };
  }
  const isOwner = resolved.access.tier === 'super' && owner?.id === auth.user.id;
  const access: AdminAccess = isOwner ? { ...resolved.access, isOwner } : resolved.access;
  // The owner holds everything, so for them the Mac is not optional.
  const late = isOwner ? await doorRefusal(req, supabase, auth.user) : early;
  if (late) return { ok: false, res: late };

  let pathname = '';
  try {
    pathname = new URL(req.url).pathname;
  } catch {
    // A request without a parseable URL is not an HTTP route; refuse below.
  }
  const section = sectionForApiPath(pathname);

  if (!isOwner) {
    if (isOwnerApi(pathname) || section.kind === 'unknown' || (owner && namesInUrl(req.url, owner.id))) {
      return { ok: false, res: adminNotFound() };
    }
    if (owner) hiddenByRequest.set(req, owner);
  }
  if (access.tier !== 'super') {
    if (section.kind === 'module') {
      const need = requiredLevel(req.method);
      if (!allows(access, section.module, need)) {
        const held = levelFor(access, section.module);
        return {
          ok: false,
          res: jsonError(
            403,
            held
              ? `You have view-only access to ${sectionLabel(section.module)}.`
              : `Your account does not have access to ${sectionLabel(section.module)}.`,
          ),
        };
      }
    }
  }

  accessByRequest.set(req, access);
  countAdminVisit({
    sessionId: unverifiedClaims(req.headers.get('Authorization') ?? '').session_id,
    userId: auth.user.id,
    referer: req.headers.get('referer'),
  });
  return { ok: true, supabase, user: auth.user, access };
}

/** The handler for an admin address, or a method, that does not exist. */
export async function adminNoRoute(req: Request): Promise<Response> {
  const auth = await withAdmin(req);
  return auth.ok ? adminNotFound() : auth.res;
}

/** Whether this person's id is anywhere in the address, however it is written. */
function namesInUrl(url: string, id: string): boolean {
  let plain = url;
  try {
    plain = decodeURIComponent(url);
  } catch {
    // A broken escape: compare what was sent.
  }
  const bare = (s: string) => s.toLowerCase().replace(/[-{}]/g, '');
  return bare(plain).includes(bare(id));
}

/**
 * Whether an admin is a Developer / Super Admin (migration 150).
 *
 * Read ONLY through the service-role client `withAdmin` hands back.
 * `authenticated` has column-level SELECT grants on profiles and
 * `is_super_admin` is deliberately not one of them — naming it in a query made
 * with the caller's JWT fails the WHOLE statement with 42501, which is how this
 * flag once took down `withAuth` for every user.
 *
 * The flag is the only source of truth. An email pattern is not: signup does
 * not prove ownership of an address, so "dev.admin@..." proves nothing.
 */
export async function isSuperAdmin(serviceClient: any, userId: string): Promise<boolean> {
  const { data, error } = await serviceClient
    .from('profiles')
    .select('is_super_admin')
    .eq('id', userId)
    .maybeSingle();
  // Fail closed: an unreadable flag is not a granted one.
  if (error || !data) return false;
  return data.is_super_admin === true;
}

/**
 * Super admin guard.
 *
 * Refuses other admins with 403 Forbidden.
 * Grants access only if caller has role='admin' AND profiles.is_super_admin.
 */
export async function withSuperAdmin(
  req: Request
): Promise<
  | { ok: true; supabase: any; user: User; access: AdminAccess }
  | { ok: false; res: NextResponse }
> {
  const auth = await withAdmin(req);
  if (!auth.ok) return auth;

  if (auth.access.tier === 'super') {
    return auth;
  }

  return {
    ok: false,
    res: jsonError(403, 'Only a super admin can do this.'),
  };
}

/** The sign-in behind an already-verified request. Same caveat as tokenAal. */
export function sessionIdOf(req: Request): string | null {
  return unverifiedClaims(req.headers.get('Authorization') ?? '').session_id ?? null;
}

const ownerCache = createTtlCache<OwnerIdentity | null>({ ttlMs: 15_000, max: 1 });

/** Tests, and a script that has just chosen another owner. */
export const forgetConsoleOwner = () => ownerCache.clear();

/**
 * Who the owner is, or null when nobody is. Every admin request asks, so the
 * answer is kept for 15 seconds. It decides whom to hide; what only the owner may
 * open is asked again in withOwner(). 'unknown' when it cannot be read: a request
 * that cannot tell whom to hide is refused.
 */
async function consoleOwner(serviceClient: any): Promise<OwnerIdentity | null | 'unknown'> {
  try {
    return await ownerCache.get('owner', async () => {
      const { data, error } = await serviceClient.rpc('console_owner_identity');
      // PGRST202: migration 272 has not reached this database, so there is nobody to hide.
      if (error && error.code !== 'PGRST202') throw error;
      const row = Array.isArray(data) ? data[0] : data;
      return row?.id ? { id: row.id, email: row.email ?? null } : null;
    });
  } catch (err) {
    logger.error('could not read the console owner', { err });
    return 'unknown';
  }
}

/**
 * What still stands between the owner and the console, or null when the door is open.
 * No Mac yet: the authenticator code first, then the registering screen, nothing else.
 */
async function doorRefusal(req: Request, supabase: any, user: User): Promise<NextResponse | null> {
  const refuse = (code: DoorProblem | AdminMfaProblem, message: string) => NextResponse.json({ error: message, code }, { status: 403 });
  let door: Door;
  try {
    door = await readDoor(supabase, user.id, sessionIdOf(req));
  } catch (err) {
    return jsonError(503, 'Could not check your sign-in. Please try again.', err);
  }
  if (door.mac) return door.open ? null : refuse('fingerprint_required', DOOR_MESSAGES.fingerprint_required);
  const mfa = adminMfaProblem({ aal: tokenAal(req), hasVerifiedFactor: hasVerifiedFactor(user), required: true });
  return mfa ? refuse(mfa, ADMIN_MFA_MESSAGES[mfa]) : refuse('fingerprint_setup_required', DOOR_MESSAGES.fingerprint_setup_required);
}

/** For /api/admin/mac alone: the owner, signed in, whether or not the door is open yet. */
export async function withOwnerAtTheDoor(req: Request): Promise<
  | { ok: true; supabase: any; user: User; door: Door; secondFactor: boolean }
  | { ok: false; res: NextResponse }
> {
  const auth = await withAuth(req, { role: 'admin' as UserRole });
  if (!auth.ok) return auth;
  const supabase = serviceRoleClient();
  if (!supabase) return { ok: false, res: jsonError(500, 'Server misconfigured: missing service role key') };
  if (!(await isConsoleOwner(supabase, auth.user.id)) || !(await isSuperAdmin(supabase, auth.user.id))) {
    return { ok: false, res: adminNotFound() };
  }
  return { ok: true, supabase, user: auth.user, door: await readDoor(supabase, auth.user.id, sessionIdOf(req)), secondFactor: tokenAal(req) === 'aal2' };
}

/**
 * The owner only: the control room and Claude. Everyone else gets a 404, and the
 * owner is refused until this sign-in was opened with their Mac (lib/owner-door.ts).
 */
export async function withOwner(req: Request): ReturnType<typeof withSuperAdmin> {
  const auth = await withAdmin(req);
  if (!auth.ok) return auth;
  // Asked again, not from the 15-second copy.
  if (!(await isConsoleOwner(auth.supabase, auth.user.id))) return { ok: false, res: adminNotFound() };
  // Claude has no sign-in of its own here: mcp_who() has already checked the connection.
  const refused = mcpReaders.has(req) ? null : await doorRefusal(req, auth.supabase, auth.user);
  if (refused) return { ok: false, res: refused };
  return auth;
}

/**
 * A Supabase client bound to the CALLER's JWT.
 *
 * Needed because `withAdmin` hands back a SERVICE-ROLE client, which has no
 * `auth.uid()`. Any RPC that guards itself with `is_admin()` will therefore
 * fail when called with it — the function cannot see who is asking. Admin
 * routes that call such an RPC need this instead.
 */
export function callerClient(req: Request) {
  const reader = mcpReaders.get(req);
  if (reader) {
    // No Supabase token here: mcp_report (265) runs the report as this person,
    // read-only, and only if it is on its list.
    return {
      rpc: (name: string, args?: Record<string, unknown>) =>
        serviceRoleClient()!.rpc('mcp_report', { p_user: reader.id, p_name: name, p_args: args ?? {} }),
    } as unknown as SupabaseClient;
  }
  return createSupabaseClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      auth: { persistSession: false, autoRefreshToken: false },
      global: {
        headers: { Authorization: req.headers.get('Authorization') ?? '' },
        fetch: (url, options) => fetch(url, { ...options, cache: 'no-store' }),
      },
    }
  );
}

// ── Who is calling, without asking twice ─────────────────────────────────────
/**
 * Opening one screen fires several reads at once, and each one used to verify
 * the token and then ask the database for the role. For READS the verified
 * answer is reused for 30 seconds.
 *
 * Writes always check again, and so does everything `fresh` (withAdmin needs
 * the current second-factor state). A refusal is never remembered.
 */
const IDENTITY_TTL_MS = 30_000;
const identityCache = createTtlCache<{ user: User; role: UserRole }>({ ttlMs: IDENTITY_TTL_MS, max: 5000 });

/**
 * Admin and other `fresh` reads are never answered from a saved copy. But one
 * console screen sends several at the same moment, and those may share the ONE
 * check that is running right now: nothing is kept once it finishes.
 */
const checksRunning = new Map<string, Promise<unknown>>();
function shareWhileRunning<T>(key: string, load: () => Promise<T>): Promise<T> {
  const running = checksRunning.get(key) as Promise<T> | undefined;
  if (running) return running;
  const check = load().finally(() => checksRunning.delete(key));
  checksRunning.set(key, check);
  return check;
}

/** Test seam. Never called in application code. */
export function __resetIdentityCache(): void {
  identityCache.clear();
}

class AuthRefused extends Error {
  constructor(readonly res: NextResponse) {
    super('auth refused');
  }
}

/** Claims of a bearer token WITHOUT checking its signature. Proves nothing alone. */
function unverifiedClaims(authHeader: string): { sub?: string; exp?: number; session_id?: string } {
  try {
    const payload = authHeader.replace(/^Bearer\s+/i, '').split('.')[1];
    return payload ? JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) : {};
  } catch {
    return {};
  }
}

/**
 * Who a verified token belongs to.
 *
 * Normally the signature is checked here, against the project's public key
 * (fetched once and cached by auth-js), so most requests need no trip to the
 * auth server. What that cannot see is an account banned since the token was
 * issued: it keeps working until the token expires, at most an hour. Signed-out
 * and removed logins are still caught by claimSession(), and a deleted account
 * by the profile read in loadIdentity().
 *
 * `fresh` asks the auth server instead. Use it where that hour matters: money,
 * account deletion, sign-in limits, and everything admin (which also needs
 * `factors`, absent from a token).
 */
async function verifyToken(supabase: any, authHeader: string, fresh: boolean): Promise<User | null> {
  if (fresh) {
    const { data, error } = await supabase.auth.getUser();
    return error ? null : ((data?.user as User | null) ?? null);
  }

  // Falls back to the auth server by itself for a token it cannot check here
  // (a legacy shared-secret signature, or a key it does not know).
  const { data, error } = await supabase.auth.getClaims(authHeader.replace(/^Bearer\s+/i, ''));
  // The key could not be fetched. That says nothing about the token, and a 401
  // here would sign the person out of a perfectly good session.
  if (error?.name === 'AuthRetryableFetchError') {
    throw new AuthRefused(jsonError(503, 'Could not check your sign-in. Please try again.', error));
  }
  const c = data?.claims;
  if (error || !c?.sub || c.role !== 'authenticated') return null;
  return {
    id: c.sub,
    aud: 'authenticated',
    role: c.role,
    email: c.email || undefined,
    phone: c.phone || undefined,
    app_metadata: c.app_metadata ?? {},
    user_metadata: c.user_metadata ?? {},
    // Not in a token. Nothing outside the `fresh` paths reads it.
    created_at: '',
  };
}

/** Verify the token and read the role. Throws AuthRefused with the response to send. */
async function loadIdentity(
  supabase: any,
  req: Request,
  authHeader: string,
  fresh: boolean,
): Promise<{ user: User; role: UserRole }> {
  const readRole = (id: string) =>
    supabase
      .from('profiles')
      // Only columns `authenticated` holds a SELECT grant on — one ungranted
      // column fails the whole query and locks every user out.
      .select('role')
      .eq('id', id)
      .single();

  // Ask both at once. The id is only a guess until the token is verified; if
  // the two disagree the role is read again for the confirmed user.
  const guessedId = unverifiedClaims(authHeader).sub;
  const [user, guessedRole] = await Promise.all([
    verifyToken(supabase, authHeader, fresh),
    guessedId ? readRole(guessedId) : null,
  ]);

  if (!user) {
    throw new AuthRefused(NextResponse.json(endedBody(await endedReason(req)), { status: 401 }));
  }

  const { data: profile, error } = guessedRole && guessedId === user.id ? guessedRole : await readRole(user.id);
  if (error || !profile) throw new AuthRefused(jsonError(403, 'Profile not found', error));
  return { user, role: profile.role as UserRole };
}

/**
 * A ceiling on every signed-in endpoint, for the many that set none of their
 * own. Far above what a person can do by tapping: it stops a runaway client or
 * a script, and costs no network call.
 */
const PER_USER_LIMITS = { read: 600, write: 180 } as const;

function overUserLimit(userId: string, isRead: boolean): NextResponse | null {
  const kind = isRead ? 'read' : 'write';
  const hit = localHit(`user:${kind}:${userId}`, PER_USER_LIMITS[kind], 60_000);
  if (hit.ok) return null;
  const res = jsonError(429, 'Too many requests — please slow down and try again shortly.');
  res.headers.set('Retry-After', String(Math.max(1, Math.ceil((hit.resetAt - Date.now()) / 1000))));
  return res;
}

/**
 * The 403 for a suspended account (migration 269), or null. 403 and not 401: an
 * app signs out on 401, signs in again and would go round for ever.
 *
 * Two doors stay open on /api/profile. Reading it: every app version loads it at
 * launch, and takes a refusal to mean the signup was never finished. Deleting
 * it: the app stores require that.
 */
export async function refuseSuspended(req: Request, userId: string): Promise<NextResponse | null> {
  if ((req.method === 'GET' || req.method === 'DELETE') && new URL(req.url).pathname === '/api/profile') return null;
  const held = await suspensionFor(userId);
  return held ? NextResponse.json({ code: SUSPENDED_CODE, error: suspendedMessage(held.endsAt) }, { status: 403 }) : null;
}

export async function withAuth(
  req: Request,
  opts?: {
    role?: UserRole;
    /** Ask the auth server, not just the token. See verifyToken(). */
    fresh?: boolean;
  }
): Promise<
  | { ok: true; supabase: any; user: User; role: UserRole }
  | { ok: false; res: NextResponse }
> {
  const authHeader = req.headers.get('Authorization');
  if (!authHeader) {
    return { ok: false, res: jsonError(401, 'Missing Authorization header') };
  }

  try {
    const supabase = createSupabaseClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        // Without this every request leaves a 30-second timer running that keeps
        // the client and the request in memory until the server crashes
        // (2026-12-30). tests/unit/server-memory.test.ts guards every client.
        auth: { persistSession: false, autoRefreshToken: false },
        global: {
          headers: {
            Authorization: authHeader,
          },
          fetch: (url, options) => fetch(url, { ...options, cache: 'no-store' }),
        },
      }
    );

    const isRead = req.method === 'GET' || req.method === 'HEAD';
    const fresh = opts?.fresh === true || opts?.role === 'admin';
    const load = () => loadIdentity(supabase, req, authHeader, fresh);
    const expired = (unverifiedClaims(authHeader).exp ?? 0) * 1000 <= Date.now() + IDENTITY_TTL_MS;
    const { user, role: userRole } =
      !isRead ? await load()
      : fresh ? await shareWhileRunning(`who:${authHeader}`, load)
      : expired ? await load()
      : await identityCache.get(authHeader, load);

    const tooMany = overUserLimit(user.id, isRead);
    if (tooMany) return { ok: false, res: tooMany };

    const refused = await refuseSuspended(req, user.id);
    if (refused) return { ok: false, res: refused };

    // One phone and one browser per account, unless allowed more (migration 210).
    const client = parseClientHeader(req);
    const ended = await claimSession(supabase, req, client);
    if (ended) {
      identityCache.delete(authHeader);
      return { ok: false, res: NextResponse.json(endedBody(ended), { status: 401 }) };
    }

    void noteBuild(supabase, req);

    if (opts?.role && userRole !== opts.role) {
      return { ok: false, res: jsonError(403, `Forbidden: Requires ${opts.role} role`) };
    }

    // Keep `profiles.last_active_at` roughly current for the re-engagement
    // nudge job (migration 142). Fire-and-forget and throttled in-process to
    // once/hour/user, so an active session doesn't write on every request; the
    // RPC itself also no-ops if the column was touched in the last 30 min.
    touchLastActive(supabase, user.id, client);

    return { ok: true, supabase, user, role: userRole };
  } catch (error) {
    // Several requests may be waiting on the same refused check; a response
    // body can only be sent once, so each gets its own copy.
    if (error instanceof AuthRefused) return { ok: false, res: error.res.clone() as NextResponse };
    return { ok: false, res: jsonError(500, 'Internal server error', error) };
  }
}

// ── Activity bump (nudges 142, daily activity history 152) ───────────────────
/**
 * `X-Influnet-Client: ios/1.4.2` (mobile, packages/api) or `web` (apiFetch).
 * Client-controlled, so it is only ever a LABEL for analytics — never used for
 * a decision. Anything unrecognised becomes `unknown`.
 */
export function parseClientHeader(req: Request): { platform: string; version: string | null } {
  const raw = (req.headers.get('x-influnet-client') ?? '').trim().toLowerCase();
  const [platform, version] = raw.split('/', 2);
  const known = platform === 'web' || platform === 'ios' || platform === 'android';
  const cleanVersion = version && /^[0-9a-z.\-+]{1,32}$/.test(version) ? version : null;
  if (known) return { platform, version: cleanVersion };
  // No header: an app build older than the header itself, which is most of what
  // is installed. The request still says what it came from — React Native uses
  // okhttp on Android and CFNetwork/Darwin on iOS — so the platform is
  // recoverable without waiting for everyone to update. The version is not, and
  // stays null rather than being guessed. Still only a label, never a decision.
  return { platform: platformFromUserAgent(req.headers.get('user-agent')), version: null };
}

/** Platform from a request's User-Agent, or 'unknown'. Analytics only. */
export function platformFromUserAgent(ua: string | null): 'web' | 'ios' | 'android' | 'unknown' {
  const s = (ua ?? '').toLowerCase();
  if (!s) return 'unknown';
  // Order matters: an in-app WebView sends a browser UA and is counted as web,
  // which is what it is — the app's own requests are the ones that say okhttp
  // or CFNetwork.
  if (s.includes('mozilla')) return 'web';
  if (s.includes('okhttp')) return 'android';
  if (s.includes('cfnetwork') || s.includes('darwin')) return 'ios';
  return 'unknown';
}

const lastActiveTouchedAt = new Map<string, number>();
// 30 min: frequent enough that the hour-of-day heatmap sees most active hours,
// rare enough that an active session writes ~2 rows an hour, not one per call.
const TOUCH_THROTTLE_MS = 30 * 60 * 1000;

function touchLastActive(
  supabase: SupabaseClient,
  userId: string,
  client: { platform: string; version: string | null },
): void {
  const now = Date.now();
  const key = `${userId}:${client.platform}`;
  const prev = lastActiveTouchedAt.get(key) ?? 0;
  if (now - prev < TOUCH_THROTTLE_MS) return;
  lastActiveTouchedAt.set(key, now);
  if (lastActiveTouchedAt.size > 5000) lastActiveTouchedAt.clear();
  // Fire-and-forget: never blocks or fails a request. touch_activity (152) also
  // bumps last_active_at; if it is missing (database behind), fall back to the
  // older touch_last_active (142) so nudges keep working.
  void (supabase.rpc as any)('touch_activity', {
    p_platform: client.platform,
    p_app_version: client.version,
  }).then(
    (res: { error?: { message?: string } | null }) => {
      if (res?.error?.message?.includes('does not exist')) {
        void (supabase.rpc as any)('touch_last_active').then(() => {}, () => {});
      }
    },
    () => {},
  );
}
