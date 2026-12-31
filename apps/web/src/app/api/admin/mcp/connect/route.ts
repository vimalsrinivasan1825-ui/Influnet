/**
 * GET  /api/admin/mcp/connect?<what Claude sent> → { app, enabled }, or 400 when
 *      the request is not a real one. The connect screen shows this.
 * POST /api/admin/mcp/connect → { redirect }
 *
 * The person pressed Allow on the connect screen. Needs the Mac's fingerprint
 * within the last 5 minutes, so an open laptop, a stolen
 * session or a click that was tricked out of someone is not enough.
 */
import { adminJson, adminNoRoute, jsonError, sessionIdOf, withOwner } from '@/lib/api';
import { auditAdmin } from '@/lib/admin-audit';
import { readDoor } from '@/lib/owner-door';
import { enforceRateLimit } from '@/lib/rate-limit';
import { issuer, newToken, readConnectParams, sha256 } from '@/lib/mcp/oauth';

const RECENT_MS = 5 * 60_000;

export async function GET(req: Request) {
  try {
    const auth = await withOwner(req);
    if (!auth.ok) return auth.res;
    const p = readConnectParams(Object.fromEntries(new URL(req.url).searchParams));
    if ('problem' in p) return jsonError(400, p.problem);
    const { data, error } = await auth.supabase.from('mcp_settings').select('enabled').single();
    if (error) return jsonError(503, 'Could not check the switch. Please try again.', error);
    return adminJson(req, { app: p.app, enabled: data.enabled });
  } catch (error) {
    return jsonError(500, 'Could not check this request', error);
  }
}

export async function POST(req: Request) {
  try {
    const auth = await withOwner(req);
    if (!auth.ok) return auth.res;
    const limited = await enforceRateLimit(req, { bucket: 'mcp:connect', key: auth.user.id, limit: 10, windowMs: 60_000 });
    if (limited) return limited;
    const { openedAt } = await readDoor(auth.supabase, auth.user.id, sessionIdOf(req));
    if (Date.now() - openedAt > RECENT_MS) return jsonError(403, 'Use your fingerprint again to connect Claude.');

    const p = readConnectParams((await req.json().catch(() => null)) ?? {});
    if ('problem' in p) return jsonError(400, p.problem);
    const { data: settings } = await auth.supabase.from('mcp_settings').select('enabled').single();
    if (!settings?.enabled) return jsonError(409, 'Claude access is off. Turn it on first.');

    const noted = await auditAdmin({ actorId: auth.user.id, actorEmail: auth.user.email, action: 'mcp_connected', targetType: 'mcp', metadata: { app: p.app }, req });
    if (!noted) return jsonError(503, 'Could not write the audit log, so nothing was connected. Please try again.');
    const code = newToken('code');
    const { error } = await auth.supabase.from('mcp_codes').insert({
      code_hash: sha256(code), user_id: auth.user.id, redirect_uri: p.redirect_uri, code_challenge: p.code_challenge, app: p.app,
    });
    if (error) return jsonError(500, 'Could not connect Claude', error);

    const to = new URL(p.redirect_uri);
    to.searchParams.set('code', code);
    if (p.state) to.searchParams.set('state', p.state);
    to.searchParams.set('iss', issuer());
    return adminJson(req, { redirect: to.toString() });
  } catch (error) {
    return jsonError(500, 'Could not connect Claude', error);
  }
}

// Every method answers, as at an address that does not exist (lib/admin-owner.ts).
export { adminNoRoute as PUT, adminNoRoute as PATCH, adminNoRoute as DELETE };
