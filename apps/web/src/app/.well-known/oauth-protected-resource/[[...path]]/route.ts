import { NextResponse } from 'next/server';
import { SCOPE, issuer, resourceUrl } from '@/lib/mcp/oauth';

/** Tells Claude where to sign in for /api/mcp (RFC 9728). Public, and says nothing secret. */
export async function GET(_req: Request, ctx: { params: Promise<{ path?: string[] }> }) {
  const path = (await ctx.params).path?.join('/');
  if (path && path !== 'api/mcp') return NextResponse.json({ error: 'not_found' }, { status: 404 });
  return NextResponse.json({
    resource: resourceUrl(), authorization_servers: [issuer()], scopes_supported: [SCOPE],
    bearer_methods_supported: ['header'], resource_name: 'Influnet',
  });
}
