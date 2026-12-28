import { NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { jsonError } from '@/lib/api';
import { enforceRateLimit } from '@/lib/rate-limit';
import { serviceRoleClient } from '@/lib/supabase/service';
import { isPayToken, proPaymentStep, RECEIPT_BUCKET, RECEIPT_TYPES } from '@/lib/payments/pro-payment';

const Body = z.object({ content_type: z.enum(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']) });

/**
 * A one-time place to upload the receipt for a Pro payment (migration 236).
 * The server picks the path, so a file can only land in this request's folder;
 * the bucket itself refuses other file types and anything over 10 MB.
 *
 * POST { content_type } → { path, upload_url }
 */
export async function POST(req: Request, context: { params: Promise<{ token: string }> }) {
  try {
    const limited = await enforceRateLimit(req, { bucket: 'pay:receipt', limit: 10, windowMs: 60_000 });
    if (limited) return limited;
    const { token } = await context.params;
    if (!isPayToken(token)) return jsonError(404, 'This payment link is not valid.');
    const parsed = Body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return jsonError(400, 'Choose a JPG, PNG, WebP or PDF file.');
    const admin = serviceRoleClient();
    if (!admin) return jsonError(503, 'Uploads are not available right now.');

    const { data: r, error: readErr } = await admin
      .from('subscription_requests').select('id, status, payment_sent_at, receipt_at').eq('pay_token', token).maybeSingle();
    if (readErr) return jsonError(500, 'Could not start the upload. Please try again.', readErr);
    if (!r) return jsonError(404, 'This payment link is not valid.');
    if (proPaymentStep(r) !== 'pay') return jsonError(409, 'We already have your receipt, or this request is closed.');

    const path = `${r.id}/${randomUUID()}.${RECEIPT_TYPES[parsed.data.content_type]}`;
    const { data, error } = await admin.storage.from(RECEIPT_BUCKET).createSignedUploadUrl(path);
    if (error || !data) return jsonError(502, 'Could not start the upload. Please try again.', error);
    return NextResponse.json({ path, upload_url: data.signedUrl });
  } catch (error) {
    return jsonError(500, 'Could not start the upload. Please try again.', error);
  }
}
