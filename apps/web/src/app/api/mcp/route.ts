/**
 * POST /api/mcp: Claude's way in (docs/operations/CLAUDE_MCP.md).
 *
 * Opens only with a token from /api/mcp/token, never with an app sign-in, a
 * cookie or a key. The token is checked in the database on every request, along
 * with the on/off switch, so turning it off or removing a connection works at once.
 */
import { NextResponse } from 'next/server';
import { jsonError } from '@/lib/api';
import { enforceRateLimit } from '@/lib/rate-limit';
import { serviceRoleClient } from '@/lib/supabase/service';
import { SCOPE, metadataUrl, sha256 } from '@/lib/mcp/oauth';
import { handleMessage, rpcError } from '@/lib/mcp/server';
import { publicOrigin } from '@/lib/site';

const MAX_BODY = 64 * 1024;
const reply = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  body === null
    ? new NextResponse(null, { status, headers: { 'Cache-Control': 'no-store', ...headers } })
    : NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store', ...headers } });

export async function POST(req: Request) {
  try {
    // A web page has an Origin. Only Claude's and our own may call this.
    const origin = req.headers.get('origin');
    if (origin && !['https://claude.ai', 'https://claude.com', publicOrigin()].includes(origin)) return reply(403, { error: 'forbidden' });

    const token = req.headers.get('authorization')?.match(/^Bearer (inf_access_[\w-]{43})$/)?.[1];
    // Before the database: guessing tokens must not cost it anything.
    const limited = await enforceRateLimit(req, token
      ? { bucket: 'mcp:call', limit: 120, windowMs: 60_000, key: sha256(token).slice(0, 16) }
      : { bucket: 'mcp:anon', limit: 60, windowMs: 60_000 });
    if (limited) return limited;

    const sb = serviceRoleClient();
    if (!sb) return jsonError(500, 'Server misconfigured: missing service role key');
    const { data, error } = token ? await sb.rpc('mcp_who', { p_token: sha256(token) }) : { data: [], error: null };
    if (error) return jsonError(503, 'Could not check the connection. Please try again.', error);
    const who = data?.[0];
    if (!who) {
      return reply(401, { error: token ? 'invalid_token' : 'unauthorized' }, {
        'WWW-Authenticate': `Bearer ${token ? 'error="invalid_token", ' : ''}resource_metadata="${metadataUrl()}", scope="${SCOPE}"`,
      });
    }

    const raw = await req.text();
    if (raw.length > MAX_BODY) return reply(413, rpcError(null, -32600, 'Request too large').body);
    let msg: unknown;
    try {
      msg = JSON.parse(raw);
    } catch {
      return reply(400, rpcError(null, -32700, 'Parse error').body);
    }
    const res = await handleMessage(msg, { connectionId: who.connection_id, userId: who.user_id, email: who.email, sb }, req);
    return reply(res.status, res.body);
  } catch (error) {
    return jsonError(500, 'Internal server error', error);
  }
}

// No streams and no sessions, so there is nothing to open or close.
const notAllowed = () => reply(405, { error: 'method_not_allowed' }, { Allow: 'POST' });
export const GET = notAllowed;
export const DELETE = notAllowed;
