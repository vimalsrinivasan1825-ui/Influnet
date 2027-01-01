import { NextResponse } from 'next/server';
import { z } from 'zod';
import { PROOF_FILE_TYPES, type ProofFileType } from '@influnet/core';
import { jsonError, withAuth } from '@/lib/api';
import { CheckRefusal, startUpload } from '@/lib/business-check';
import { enforceRateLimit } from '@/lib/rate-limit';

const Body = z.object({ content_type: z.enum(Object.keys(PROOF_FILE_TYPES) as [ProofFileType, ...ProofFileType[]]) });

/**
 * A one-time place to put one registration paper or photo, in a private folder.
 * The server picks the path; the bucket refuses other types and anything over
 * 10 MB. Nothing is saved until the path is sent back to /api/business-check.
 *
 * POST { content_type } → { path, upload_url }
 */
export async function POST(req: Request) {
  try {
    const auth = await withAuth(req);
    if (!auth.ok) return auth.res;
    if (auth.role !== 'business_owner') return jsonError(403, 'This is for business accounts.');
    const limited = await enforceRateLimit(req, { bucket: 'business:upload', limit: 20, windowMs: 600_000, key: auth.user.id });
    if (limited) return limited;
    const parsed = Body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return jsonError(400, 'Choose a JPG, PNG, WebP or PDF file.');
    return NextResponse.json(await startUpload(auth.user.id, parsed.data.content_type));
  } catch (error) {
    if (error instanceof CheckRefusal) return jsonError(error.status, error.message);
    return jsonError(500, 'Could not start the upload. Please try again.', error);
  }
}
