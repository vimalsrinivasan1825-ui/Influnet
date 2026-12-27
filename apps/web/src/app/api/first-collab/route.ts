import { after, NextResponse } from 'next/server';
import { z } from 'zod';
import { isValidIndianPhone, toE164India } from '@influnet/core';
import { jsonError, withAuth } from '@/lib/api';
import { enforceRateLimit } from '@/lib/rate-limit';
import {
  acceptCollab, askForHelp, askQuestion, firstCollabState, openCollab, planReel, putOff, readReel, replaceReel, sendReel, sendViews, tryAgain,
  type StepResult,
} from '@/lib/first-collab';

/**
 * The creator's collab with Influnet itself (migration 224).
 *
 * GET   → FirstCollabState (see @influnet/core)
 * POST  { action, … } → the state after it, so the app never guesses the next step
 */
const reason = z.enum(['busy', 'paid', 'fit', 'unsure']);
const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('open'), where: z.string().max(40).regex(/^[a-z_]+$/) }),
  z.object({ action: z.literal('ask'), key: z.string().max(40) }),
  z.object({ action: z.literal('later'), reason: reason.optional() }),
  z.object({ action: z.literal('accept') }),
  z.object({ action: z.literal('plan'), idea: z.enum(['projects', 'profile', 'day']), post_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }),
  z.object({ action: z.literal('link'), url: z.string().max(500), replace: z.boolean().optional() }),
  z.object({ action: z.literal('check') }),
  z.object({ action: z.literal('views'), url: z.string().url().max(500), views: z.number().int().min(0).max(1_000_000_000) }),
  z.object({ action: z.literal('retry') }),
  z.object({
    action: z.literal('help'), way: z.enum(['call', 'app']), phone: z.string().max(24).optional(),
    best_time: z.enum(['morning', 'afternoon', 'evening']).optional(), reason: reason.optional(), note: z.string().max(500).optional(),
  }),
]);



export async function GET(req: Request) {
  try {
    const auth = await withAuth(req);
    if (!auth.ok) return auth.res;
    if (auth.role !== 'influencer') return NextResponse.json({ enabled: false, collab: null, locked: null, trail: [], help: null, handle: null });
    return NextResponse.json(await firstCollabState(auth.user.id));
  } catch (error) {
    return jsonError(500, 'Could not load your collab', error);
  }
}

export async function POST(req: Request) {
  try {
    const auth = await withAuth(req);
    if (!auth.ok) return auth.res;
    if (auth.role !== 'influencer') return jsonError(403, 'This is for creators');
    const me = auth.user.id;
    const limited = await enforceRateLimit(req, { bucket: 'first-collab', limit: 60, windowMs: 60_000, key: me });
    if (limited) return limited;
    const parsed = Body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return jsonError(400, parsed.error.issues[0]?.message ?? 'Validation failed');
    const b = parsed.data;

    if (b.action === 'link' || b.action === 'check') {
      // Each one is a paid Instagram lookup.
      const busy = await enforceRateLimit(req, { bucket: 'first-collab:reel', limit: 6, windowMs: 60 * 60_000, key: me });
      if (busy) return busy;
    }

    let done: StepResult;
    switch (b.action) {
      case 'open': done = await openCollab(me, b.where); break;
      case 'ask': done = await askQuestion(me, b.key); break;
      case 'later': done = await putOff(me, b.reason ?? null); break;
      case 'accept': done = await acceptCollab(me); break;
      case 'plan': done = await planReel(me, b.idea, b.post_on); break;
      case 'link': done = await (b.replace ? replaceReel : sendReel)(me, b.url); break;
      case 'check': done = { ok: true }; break;
      case 'views': done = await sendViews(me, b.url, b.views); break;
      case 'retry': done = await tryAgain(me); break;
      case 'help': {
        if (b.way === 'call' && !isValidIndianPhone(b.phone)) return jsonError(400, 'Enter a mobile number we can call');
        done = await askForHelp(me, { ...b, phone: b.phone ? toE164India(b.phone) : undefined });
      }
    }
    if (!done.ok) return jsonError(done.status, done.error);
    if (b.action === 'link') after(() => readReel(me));
    if (b.action === 'check') await readReel(me);
    return NextResponse.json(await firstCollabState(me));
  } catch (error) {
    return jsonError(500, 'Could not save that', error);
  }
}
