/**
 * Query parameters, the paging cursor and the database calls behind
 * /api/tcc/v1.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import type { CustomerFacts } from './serialize';

export const DEFAULT_LIMIT = 200;
export const MAX_LIMIT = 500;

const ISO_WITH_ZONE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface Cursor {
  u: string;
  i: string;
}

export function encodeCursor(cursor: Cursor): string {
  return Buffer.from(JSON.stringify(cursor)).toString('base64url');
}

export function decodeCursor(raw: string): Cursor | null {
  try {
    const value = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
    if (typeof value?.u !== 'string' || typeof value?.i !== 'string') return null;
    if (!ISO_WITH_ZONE.test(value.u) || !UUID.test(value.i)) return null;
    return { u: value.u, i: value.i };
  } catch {
    return null;
  }
}

export interface ListParams {
  updatedSince: string | null;
  cursor: Cursor | null;
  limit: number;
}

/** `{ error }` carries the message for a 400. */
export function parseListParams(params: URLSearchParams): ListParams | { error: string } {
  const since = params.get('updated_since');
  if (since !== null && (!ISO_WITH_ZONE.test(since) || Number.isNaN(Date.parse(since)))) {
    return { error: 'updated_since must be an ISO 8601 timestamp with a time zone.' };
  }

  const rawLimit = params.get('limit');
  const limit = rawLimit === null ? DEFAULT_LIMIT : Number(rawLimit);
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
    return { error: `limit must be a whole number from 1 to ${MAX_LIMIT}.` };
  }

  // Accepted for the contract. Deleted accounts leave no record to return: the
  // profile row is removed and the tombstone holds no name or phone.
  const includeDeleted = params.get('include_deleted');
  if (includeDeleted !== null && includeDeleted !== 'true' && includeDeleted !== 'false') {
    return { error: 'include_deleted must be true or false.' };
  }

  const rawCursor = params.get('cursor');
  const cursor = rawCursor === null ? null : decodeCursor(rawCursor);
  if (rawCursor !== null && !cursor) return { error: 'cursor is not one this API issued.' };

  return { updatedSince: since, cursor, limit };
}

export async function fetchFacts(
  db: SupabaseClient,
  args: {
    id?: string;
    phoneKey?: string;
    updatedSince?: string | null;
    cursor?: Cursor | null;
    limit?: number;
  },
): Promise<CustomerFacts[]> {
  const { data, error } = await db.rpc('tcc_customer_facts', {
    p_id: args.id ?? null,
    p_phone_key: args.phoneKey ?? null,
    p_updated_since: args.updatedSince ?? null,
    p_after_updated_at: args.cursor?.u ?? null,
    p_after_id: args.cursor?.i ?? null,
    p_limit: args.limit ?? DEFAULT_LIMIT,
  });
  if (error) throw error;
  return (data ?? []) as CustomerFacts[];
}

export async function countCustomers(db: SupabaseClient): Promise<number> {
  const { data, error } = await db.rpc('tcc_customer_count');
  if (error) throw error;
  return data as number;
}
