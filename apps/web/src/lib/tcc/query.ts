/**
 * Query parameters, the paging cursor and the database calls behind
 * /api/tcc/v1.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import type { CustomerFacts, DeletedFacts } from './serialize';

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
  /** Deleted accounts come back as stubs (id and dates only). */
  includeDeleted: boolean;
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

  // Deleted accounts come back as stubs from deleted_accounts (migration 153):
  // id and dates only, since no name or phone is kept for them.
  const includeDeleted = params.get('include_deleted');
  if (includeDeleted !== null && includeDeleted !== 'true' && includeDeleted !== 'false') {
    return { error: 'include_deleted must be true or false.' };
  }

  const rawCursor = params.get('cursor');
  const cursor = rawCursor === null ? null : decodeCursor(rawCursor);
  if (rawCursor !== null && !cursor) return { error: 'cursor is not one this API issued.' };

  return { updatedSince: since, cursor, limit, includeDeleted: includeDeleted === 'true' };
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

export async function fetchDeleted(
  db: SupabaseClient,
  args: { id?: string; updatedSince?: string | null; cursor?: Cursor | null; limit?: number },
): Promise<DeletedFacts[]> {
  const { data, error } = await db.rpc('tcc_deleted_facts', {
    p_id: args.id ?? null,
    p_updated_since: args.updatedSince ?? null,
    p_after_updated_at: args.cursor?.u ?? null,
    p_after_id: args.cursor?.i ?? null,
    p_limit: args.limit ?? DEFAULT_LIMIT,
  });
  if (error) throw error;
  return (data ?? []) as DeletedFacts[];
}

/** When each Pro customer's current run started, and when a past one ended (migration 203). */
export async function fetchPlanDates(
  db: SupabaseClient,
  ids: string[],
): Promise<Map<string, { started_at: string | null; cancelled_at: string | null }>> {
  const out = new Map<string, { started_at: string | null; cancelled_at: string | null }>();
  if (!ids.length) return out;
  const { data, error } = await db.rpc('tcc_plan_dates', { p_ids: ids });
  if (error) throw error;
  for (const r of (data ?? []) as { user_id: string; started_at: string | null; cancelled_at: string | null }[]) {
    out.set(r.user_id, { started_at: r.started_at, cancelled_at: r.cancelled_at });
  }
  return out;
}

/** What each Pro customer's current plan is worth a month (migration 281). */
export async function fetchPlanValues(db: SupabaseClient, ids: string[]): Promise<Map<string, number | null>> {
  if (!ids.length) return new Map();
  const { data, error } = await db.rpc('tcc_plan_values', { p_ids: ids });
  if (error) throw error;
  return new Map(((data ?? []) as { user_id: string; monthly_paise: number | null }[]).map((r) => [r.user_id, r.monthly_paise]));
}

/** Customers with their plan dates and its monthly value filled in. */
export async function withPlanDates(db: SupabaseClient, rows: CustomerFacts[]): Promise<CustomerFacts[]> {
  const ids = rows.map((r) => r.id);
  const [dates, values] = await Promise.all([fetchPlanDates(db, ids), fetchPlanValues(db, ids)]);
  return rows.map((r) => ({
    ...r,
    plan_monthly_paise: values.get(r.id) ?? null,
    plan_started_at: dates.get(r.id)?.started_at ?? null,
    plan_cancelled_at: dates.get(r.id)?.cancelled_at ?? null,
  }));
}

/** Live customers and deleted stubs as one stream in (updated_at, id) order. */
export function mergeByStamp<A extends { updated_at: string; id: string }, B extends { updated_at: string; id: string }>(
  a: A[],
  b: B[],
): (A | B)[] {
  const key = (r: { updated_at: string; id: string }) => [Date.parse(r.updated_at), r.id] as const;
  return [...a, ...b].sort((x, y) => {
    const [tx, ix] = key(x);
    const [ty, iy] = key(y);
    return tx - ty || (ix < iy ? -1 : ix > iy ? 1 : 0);
  });
}

export const MAX_STATS_DAYS = 400;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** YYYY-MM-DD today in India. */
export const istToday = (now = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(now);

/** `from`, `to` for stats/daily. `{ error }` carries the message for a 400. */
export function parseStatsParams(params: URLSearchParams, now = new Date()): { from: string; to: string } | { error: string } {
  const valid = (v: string) => DAY.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().startsWith(v);
  const from = params.get('from');
  const to = params.get('to') ?? istToday(now);
  if (!from) return { error: 'from is required (YYYY-MM-DD).' };
  if (!valid(from) || !valid(to)) return { error: 'from and to must be dates as YYYY-MM-DD.' };
  const days = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000 + 1;
  if (days < 1) return { error: 'from must not be after to.' };
  if (days > MAX_STATS_DAYS) return { error: `At most ${MAX_STATS_DAYS} days per call.` };
  return { from, to };
}

export interface DailyRow {
  day: string;
  signups: number;
  deletions: number;
  active_users: number;
  premium_started: number;
  premium_cancelled: number;
  renewals: number;
  revenue_paise: number | string;
}

export async function fetchDailyStats(db: SupabaseClient, from: string, to: string): Promise<DailyRow[]> {
  const { data, error } = await db.rpc('tcc_daily_stats', { p_from: from, p_to: to });
  if (error) throw error;
  return (data ?? []) as DailyRow[];
}

export async function fetchStatsSince(db: SupabaseClient): Promise<string | null> {
  const { data, error } = await db.rpc('tcc_stats_since');
  if (error) throw error;
  return (data as string | null) ?? null;
}
