import { NextResponse } from 'next/server';
import { SCOPE, issuer } from '@/lib/mcp/oauth';

/** How to sign in (RFC 8414). The page itself is inside the admin console. */
export async function GET() {
  const base = issuer();
  return NextResponse.json({
    issuer: base,
    authorization_endpoint: `${base}/dashboard/admin/claude/connect`,
    token_endpoint: `${base}/api/mcp/token`,
    registration_endpoint: `${base}/api/mcp/register`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    token_endpoint_auth_methods_supported: ['none'],
    code_challenge_methods_supported: ['S256'],
    scopes_supported: [SCOPE],
    authorization_response_iss_parameter_supported: true,
  });
}
