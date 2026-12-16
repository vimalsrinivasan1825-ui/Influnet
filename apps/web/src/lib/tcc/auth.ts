/**
 * The one key check for every /api/tcc/v1 route.
 *
 * TCC is another company's server: it authenticates with an API key, never with
 * a user session, and a user's access token is refused here. The database client
 * is only handed to a route after the key has been verified.
 *
 * Never log the key, the Authorization header or a request body.
 */

import { createHash, timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { serviceRoleClient } from '@/lib/service-client';
import { enforceRateLimit } from '@/lib/rate-limit';
import { logger } from '@/lib/logger';
import { captureException } from '@/lib/observability';

export const TCC_KEY_MARKER = 'influnet_live_';
const SCOPE = 'tcc:read';
const NO_STORE = { 'Cache-Control': 'no-store' };

export type TccErrorCode =
  | 'bad_request'
  | 'invalid_api_key'
  | 'forbidden'
  | 'not_found'
  | 'rate_limited'
  | 'server_error';

export function tccError(status: number, code: TccErrorCode, message: string) {
  return NextResponse.json({ error: { code, message } }, { status, headers: NO_STORE });
}

export function tccJson(body: unknown) {
  return NextResponse.json(body, { headers: NO_STORE });
}

const badKey = () => tccError(401, 'invalid_api_key', 'API key is missing, wrong or revoked.');

export function hashKey(key: string): string {
  return createHash('sha256').update(key).digest('hex');
}

export async function withTccKey(
  req: Request,
  handler: (db: SupabaseClient) => Promise<NextResponse>,
): Promise<NextResponse> {
  const started = Date.now();
  const path = new URL(req.url).pathname;
  let prefix = 'none';

  const done = (res: NextResponse) => {
    logger.info('tcc api request', {
      keyPrefix: prefix,
      path,
      status: res.status,
      durationMs: Date.now() - started,
    });
    return res;
  };

  try {
    const key = req.headers.get('authorization')?.match(/^Bearer\s+(\S+)\s*$/i)?.[1];
    if (!key || !key.startsWith(TCC_KEY_MARKER)) return done(badKey());

    const db = serviceRoleClient();
    if (!db) {
      logger.error('tcc api: service role key is not configured');
      return done(tccError(500, 'server_error', 'The API is not configured.'));
    }

    const hash = hashKey(key);
    const { data: row, error } = await db
      .from('api_keys')
      .select('id, key_prefix, key_hash, scopes, last_used_at, revoked_at')
      .eq('key_hash', hash)
      .maybeSingle();
    if (error) throw error;
    if (
      !row ||
      row.revoked_at ||
      !timingSafeEqual(Buffer.from(row.key_hash), Buffer.from(hash))
    ) {
      return done(badKey());
    }
    prefix = row.key_prefix;

    if (!row.scopes?.includes(SCOPE)) {
      return done(tccError(403, 'forbidden', 'This key cannot read customer data.'));
    }

    const limited = await enforceRateLimit(req, {
      bucket: 'tcc:api',
      key: row.key_prefix,
      limit: 120,
      windowMs: 60_000,
    });
    if (limited) {
      const res = tccError(429, 'rate_limited', 'Too many requests. Try again shortly.');
      res.headers.set('Retry-After', limited.headers.get('Retry-After') ?? '60');
      return done(res);
    }

    // At most one write a minute per key.
    if (!row.last_used_at || Date.now() - Date.parse(row.last_used_at) > 60_000) {
      const { error: touchError } = await db
        .from('api_keys')
        .update({ last_used_at: new Date().toISOString() })
        .eq('id', row.id);
      if (touchError) logger.warn('tcc api: could not record key use', { keyPrefix: prefix });
    }

    return done(await handler(db));
  } catch (err) {
    logger.error('tcc api request failed', { keyPrefix: prefix, path, err });
    captureException(err, { tags: { api: 'tcc' } });
    // Never a database message: it can carry SQL or customer values.
    return done(tccError(500, 'server_error', 'Something went wrong.'));
  }
}
