import { NextResponse } from 'next/server';
import { z } from 'zod';
import { normalizeProfileLinkUrl, profileLinkProblem } from '@influnet/core';
import { withAuth, jsonError } from '@/lib/api';
import { enforceRateLimit } from '@/lib/rate-limit';
import { fetchLinkPreview } from '@/lib/link-preview';
import { copyImageToCloudinary } from '@/lib/storage/cloudinary';

const BodySchema = z.object({ url: z.string().min(1).max(500) });

/**
 * POST: read a page's name, one line and picture, to fill in a creator's link.
 * Saves nothing on the profile. A page we cannot read answers 200 with nulls:
 * the creator types the words instead.
 */
export async function POST(req: Request) {
  try {
    const auth = await withAuth(req);
    if (!auth.ok) return auth.res;
    const { user, role } = auth;
    if (role !== 'influencer') return jsonError(403, 'Only creators have links');

    const limited = await enforceRateLimit(req, { bucket: 'profile:link-preview', limit: 10, windowMs: 60_000, key: user.id });
    if (limited) return limited;

    const parsed = BodySchema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) return jsonError(400, 'Enter a full web address, like https://myshop.in.');
    const url = normalizeProfileLinkUrl(parsed.data.url);
    const problem = profileLinkProblem({ title: 'link', url });
    if (problem) return jsonError(400, problem);

    const page = await fetchLinkPreview(url);
    const image = page.image ? await copyImageToCloudinary(page.image, 'profile', user.id) : null;
    return NextResponse.json({ title: page.title, description: page.description, image });
  } catch (error: any) {
    return jsonError(500, 'Internal server error', error);
  }
}
