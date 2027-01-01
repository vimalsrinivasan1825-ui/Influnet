import { NextResponse } from 'next/server';
import { z } from 'zod';
import { BUSINESS_PAPERS, mapLink, type BusinessPaper } from '@influnet/core';
import { jsonError, withAuth } from '@/lib/api';
import { businessCheckState, CheckRefusal, removeProof, saveDetails, saveFile, savePlace, sendForChecking, takeBack } from '@/lib/business-check';
import { enforceRateLimit } from '@/lib/rate-limit';
import { GstNumberSchema, WebsiteSchema } from '@/lib/validators';

/**
 * What a business sends so that we can check it is real (migration 301).
 *
 * GET → { check }: the step, what is there and what is missing. Files are
 *       described, never linked.
 * POST { action } → { check }, one of
 *   details    gst_number, website, instagram_handle, facebook_handle, linkedin_handle
 *   file       kind 'paper' | 'photo', path (from /upload), paper_type
 *   place      latitude, longitude, accuracy, or map_location (a maps link)
 *   remove     kind 'paper' | 'photo' | 'place'
 *   send       to our team; refused until there is enough
 *   take_back  to change something after sending
 */
const text = z.string().trim().max(300);
const Body = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('details'), gst_number: GstNumberSchema.optional(), website: WebsiteSchema.optional(),
    instagram_handle: text.optional(), facebook_handle: text.optional(), linkedin_handle: text.optional(),
  }),
  z.object({
    action: z.literal('file'), kind: z.enum(['paper', 'photo']), path: z.string().max(120),
    paper_type: z.enum(BUSINESS_PAPERS.map((p) => p.key) as [BusinessPaper, ...BusinessPaper[]]).optional(),
  }),
  z.object({
    action: z.literal('place'), latitude: z.number().min(-90).max(90).optional(), longitude: z.number().min(-180).max(180).optional(),
    accuracy: z.number().min(0).optional(), map_location: z.string().trim().max(1000).optional(),
  }),
  z.object({ action: z.literal('remove'), kind: z.enum(['paper', 'photo', 'place']) }),
  z.object({ action: z.literal('send') }),
  z.object({ action: z.literal('take_back') }),
]);

const answer = async (userId: string) => NextResponse.json({ check: await businessCheckState(userId) }, { headers: { 'Cache-Control': 'private, no-store' } });

export async function GET(req: Request) {
  try {
    const auth = await withAuth(req);
    if (!auth.ok) return auth.res;
    if (auth.role !== 'business_owner') return jsonError(403, 'This is for business accounts.');
    return await answer(auth.user.id);
  } catch (error) {
    if (error instanceof CheckRefusal) return jsonError(error.status, error.message);
    return jsonError(500, 'Could not load this. Please try again.', error);
  }
}

export async function POST(req: Request) {
  try {
    const auth = await withAuth(req);
    if (!auth.ok) return auth.res;
    if (auth.role !== 'business_owner') return jsonError(403, 'This is for business accounts.');
    const me = auth.user.id;
    const limited = await enforceRateLimit(req, { bucket: 'business:check', limit: 30, windowMs: 60_000, key: me });
    if (limited) return limited;
    const parsed = Body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return jsonError(400, parsed.error.issues[0]?.message ?? 'Please check what you typed.');
    const b = parsed.data;

    if (b.action === 'details') await saveDetails(me, b);
    else if (b.action === 'file') await saveFile(me, b.kind, b.path, b.paper_type ?? null);
    else if (b.action === 'remove') await removeProof(me, b.kind);
    else if (b.action === 'take_back') await takeBack(me);
    else if (b.action === 'place') {
      if (b.map_location !== undefined) {
        const link = mapLink(b.map_location);
        if (!link) return jsonError(400, 'Paste a link from Google Maps or Apple Maps.');
        await savePlace(me, { map_location: link });
      } else if (b.latitude !== undefined && b.longitude !== undefined) await savePlace(me, { latitude: b.latitude, longitude: b.longitude, accuracy: b.accuracy });
      else return jsonError(400, 'We did not get a location. Please try again.');
    } else {
      const often = await enforceRateLimit(req, { bucket: 'business:check-send', limit: 10, windowMs: 3_600_000, key: me });
      if (often) return often;
      await sendForChecking(me);
    }
    return await answer(me);
  } catch (error) {
    if (error instanceof CheckRefusal) return jsonError(error.status, error.message);
    return jsonError(500, 'Could not save this. Please try again.', error);
  }
}
