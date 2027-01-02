import { NextResponse } from 'next/server';
import { z } from 'zod';
import { PAY_LIMITS } from '@influnet/core';
import { jsonError, withAuth } from '@/lib/api';
import { hideSuggestion, readSuggestions, saveBudget } from '@/lib/creator-suggestions';
import { enforceRateLimit } from '@/lib/rate-limit';

/**
 * At most six creators who fit what a business can pay one creator (migration 309).
 *
 * GET → { budget, creators }. `budget` is null until they said it, and `creators` is then empty.
 * POST { min, max } → the same, for the new budget. One of the two may be null.
 * DELETE ?creator=<id> → the same, without that creator and with somebody else in their place.
 */
const Pay = z.number().int().min(0).max(PAY_LIMITS.most).nullable();
const Budget = z.object({ min: Pay, max: Pay })
  .refine((b) => (b.max ?? b.min ?? 0) >= PAY_LIMITS.least, 'too little')
  .refine((b) => b.min === null || b.max === null || b.min <= b.max, 'upside down');
const noStore = { headers: { 'Cache-Control': 'private, no-store' } };

async function brand(req: Request) {
  const auth = await withAuth(req);
  if (!auth.ok) return { res: auth.res };
  if (auth.role !== 'business_owner') return { res: jsonError(403, 'This is for business accounts.') };
  const limited = await enforceRateLimit(req, { bucket: 'creator-suggestions', limit: 60, windowMs: 60_000, key: auth.user.id });
  return limited ? { res: limited } : { id: auth.user.id };
}

export async function GET(req: Request) {
  try {
    const me = await brand(req);
    if (me.res) return me.res;
    return NextResponse.json(await readSuggestions(me.id), noStore);
  } catch (error) {
    return jsonError(500, 'Could not load creators', error);
  }
}

export async function POST(req: Request) {
  try {
    const me = await brand(req);
    if (me.res) return me.res;
    const parsed = Budget.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return jsonError(400, `Enter an amount of ₹${PAY_LIMITS.least} or more.`);
    await saveBudget(me.id, parsed.data);
    return NextResponse.json(await readSuggestions(me.id), noStore);
  } catch (error) {
    return jsonError(500, 'Could not save your budget', error);
  }
}

export async function DELETE(req: Request) {
  try {
    const me = await brand(req);
    if (me.res) return me.res;
    const id = z.string().uuid().safeParse(new URL(req.url).searchParams.get('creator'));
    if (!id.success) return jsonError(400, 'Which creator?');
    await hideSuggestion(me.id, id.data);
    return NextResponse.json(await readSuggestions(me.id), noStore);
  } catch (error) {
    return jsonError(500, 'Could not hide this creator', error);
  }
}
