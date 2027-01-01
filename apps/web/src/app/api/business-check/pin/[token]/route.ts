import { NextResponse } from 'next/server';
import { z } from 'zod';
import { jsonError } from '@/lib/api';
import { CheckRefusal, usePin as savePin } from '@/lib/business-check';
import { enforceRateLimit } from '@/lib/rate-limit';

const Body = z.object({ latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180), accuracy: z.number().min(0).optional() });

/**
 * Saves the one pin a business chose to share, from the page the app opened. The
 * unguessable token is the only key; it can write one place and read nothing.
 *
 * POST { latitude, longitude, accuracy? } → { ok }
 */
export async function POST(req: Request, context: { params: Promise<{ token: string }> }) {
  try {
    const limited = await enforceRateLimit(req, { bucket: 'business:pin-save', limit: 10, windowMs: 60_000 });
    if (limited) return limited;
    const parsed = Body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return jsonError(400, 'We did not get a location. Please try again.');
    await savePin((await context.params).token, parsed.data);
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof CheckRefusal) return jsonError(error.status, error.message);
    return jsonError(500, 'Could not save the location. Please try again.', error);
  }
}
