/**
 * POST /api/mcp/register → the one client id we have (RFC 7591).
 *
 * Claude asks for this before it signs in. Nothing is stored and nothing is
 * granted: the answer is the same for everyone, and an address we do not send
 * codes to is refused here and again when connecting.
 */
import { NextResponse } from 'next/server';
import { enforceRateLimit } from '@/lib/rate-limit';
import { CLIENT_ID, SCOPE, appForRedirect } from '@/lib/mcp/oauth';

export async function POST(req: Request) {
  const limited = await enforceRateLimit(req, { bucket: 'mcp:register', limit: 30, windowMs: 60_000 });
  if (limited) return limited;
  const body = (await req.json().catch(() => null)) as { redirect_uris?: unknown } | null;
  const uris = body?.redirect_uris;
  if (!Array.isArray(uris) || uris.length === 0 || uris.length > 5 || !uris.every(appForRedirect)) {
    return NextResponse.json({ error: 'invalid_redirect_uri', error_description: 'Only Claude can connect here.' }, { status: 400 });
  }
  return NextResponse.json({
    client_id: CLIENT_ID, client_name: 'Claude', redirect_uris: uris, scope: SCOPE,
    grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none',
  }, { status: 201, headers: { 'Cache-Control': 'no-store' } });
}
