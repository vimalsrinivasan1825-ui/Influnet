/**
 * POST /api/mcp/token (form) → { access_token, refresh_token, … }
 *
 * Swaps a one-time code, or a refresh token, for new tokens. The rules live in
 * mcp_redeem_code() and mcp_refresh() (migration 265), where a row lock makes
 * "works once" true. Every refusal is the same answer: it must not say why.
 */
import { NextResponse } from 'next/server';
import { jsonError } from '@/lib/api';
import { enforceRateLimit } from '@/lib/rate-limit';
import { serviceRoleClient } from '@/lib/supabase/service';
import { CLIENT_ID, SCOPE, challengeOf, newToken, resourceUrl, sha256 } from '@/lib/mcp/oauth';

const answer = (status: number, body: unknown) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store', Pragma: 'no-cache' } });

export async function POST(req: Request) {
  const limited = await enforceRateLimit(req, { bucket: 'mcp:token', limit: 30, windowMs: 60_000, strict: true });
  if (limited) return limited;
  try {
    const raw = await req.text();
    const form = new URLSearchParams(raw.length > 8192 ? '' : raw);
    const get = (k: string) => form.get(k) ?? '';
    if (get('client_id') !== CLIENT_ID) return answer(400, { error: 'invalid_client' });
    if (form.has('resource') && get('resource') !== resourceUrl()) return answer(400, { error: 'invalid_target' });

    const sb = serviceRoleClient();
    if (!sb) return jsonError(500, 'Server misconfigured: missing service role key');
    const access = newToken('access');
    const refresh = newToken('refresh');
    const fresh = { p_access: sha256(access), p_refresh: sha256(refresh) };

    let result;
    if (get('grant_type') === 'authorization_code') {
      if (!/^[\w.~-]{43,128}$/.test(get('code_verifier'))) return answer(400, { error: 'invalid_grant' });
      result = await sb.rpc('mcp_redeem_code', {
        p_code: sha256(get('code')), p_challenge: challengeOf(get('code_verifier')), p_redirect: get('redirect_uri'), ...fresh,
      });
    } else if (get('grant_type') === 'refresh_token') {
      result = await sb.rpc('mcp_refresh', { p_token: sha256(get('refresh_token')), ...fresh });
    } else {
      return answer(400, { error: 'unsupported_grant_type' });
    }
    if (result.error) return jsonError(503, 'Could not sign Claude in. Please try again.', result.error);
    if (result.data !== true) return answer(400, { error: 'invalid_grant' });
    return answer(200, { access_token: access, token_type: 'Bearer', expires_in: 3600, refresh_token: refresh, scope: SCOPE });
  } catch (error) {
    return jsonError(500, 'Internal server error', error);
  }
}
