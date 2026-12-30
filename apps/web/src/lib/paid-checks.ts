/**
 * One paid check, then wait 24 hours (migration 262). Every button that reads a social
 * account from outside goes through here, because each reading is billed.
 *
 * If the table cannot be reached the check is allowed: the routes keep their short
 * rate limits as well, and a broken counter must not stop someone verifying.
 */
import { waitText } from '@influnet/core';
import { NextResponse } from 'next/server';
import { logger } from '@/lib/logger';
import { serviceRoleClient } from '@/lib/supabase/service';

const DAY_MS = 24 * 60 * 60_000;

/** Looks for their link before an account is proven: the first, and two more after fixing it. */
export const PROVE_TRIES = 3;

export type PaidCheck =
  | { ok: true; left: number | null; /** The network never answered, so it does not count. */ undo: () => Promise<void> }
  | { ok: false; againAt: string };

const allowed: PaidCheck = { ok: true, left: null, undo: async () => {} };

export async function takeCheck(userId: string, kind: string, limit = 1): Promise<PaidCheck> {
  const admin = serviceRoleClient() as any;
  if (!admin) return allowed;
  try {
    const { data, error } = await admin.rpc('take_paid_check', { p_user: userId, p_kind: kind.slice(0, 120), p_limit: limit });
    if (error || !data) {
      logger.warn('paid check: could not be counted', { kind, error: error?.message });
      return allowed;
    }
    if (!data.ok) return { ok: false, againAt: data.again_at };
    return {
      ok: true,
      left: data.left,
      undo: async () => {
        const { error: undoErr } = await admin.from('paid_checks').delete().eq('id', data.id);
        if (undoErr) logger.warn('paid check: could not be given back', { kind, error: undoErr.message });
      },
    };
  } catch (err) {
    logger.warn('paid check: could not be counted', { kind, error: String(err) });
    return allowed;
  }
}

/** When each kind of check used in the last 24 hours opens again. For kinds allowed once. */
export async function nextChecks(userId: string): Promise<Record<string, string>> {
  try {
    const { data } = await (serviceRoleClient() as any)
      .from('paid_checks').select('kind, created_at').eq('user_id', userId)
      .gt('created_at', new Date(Date.now() - DAY_MS).toISOString()).order('created_at', { ascending: true });
    return Object.fromEntries(((data ?? []) as { kind: string; created_at: string }[])
      .map((r) => [r.kind, new Date(Date.parse(r.created_at) + DAY_MS).toISOString()]));
  } catch {
    return {};
  }
}

/** The refusal, in words an older app can show as they are. */
export function waitResponse(what: string, againAt: string) {
  return NextResponse.json({ error: `${what} You can do it again ${waitText(againAt)}.`, again_at: againAt }, { status: 429 });
}
