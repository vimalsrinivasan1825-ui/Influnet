import { NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { withAuth, jsonError } from '@/lib/api';
import { enforceRateLimit } from '@/lib/rate-limit';
import { serviceRoleClient } from '@/lib/supabase/service';
import { PROOF_BUCKET } from '@/lib/payments/outside-payment';

const EXTENSION = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' } as const;
const Schema = z.object({ content_type: z.enum(['image/jpeg', 'image/png', 'image/webp']) });

// POST: a one-time place to upload a payment screenshot. The server picks the
// path, so a file can only land in this project's own private folder.
export async function POST(req: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const auth = await withAuth(req);
    if (!auth.ok) return auth.res;
    const { supabase, user } = auth;
    const limited = await enforceRateLimit(req, { bucket: 'payments:proof', limit: 20, windowMs: 60_000, key: user.id });
    if (limited) return limited;

    const projectId = parseInt((await context.params).id, 10);
    if (Number.isNaN(projectId)) return jsonError(400, 'Invalid project id');
    const parsed = Schema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) return jsonError(400, 'Choose a JPG, PNG or WebP picture.');

    const { data: project } = await supabase
      .from('campaign_projects').select('owner_user_id').eq('id', projectId).maybeSingle();
    if (!project) return jsonError(404, 'Project not found');
    if (project.owner_user_id !== user.id) return jsonError(403, 'Only the brand can add proof of payment.');

    const admin = serviceRoleClient();
    if (!admin) return jsonError(503, 'Uploads are not available right now.');
    const path = `${projectId}/payments/${randomUUID()}.${EXTENSION[parsed.data.content_type]}`;
    const { data, error } = await admin.storage.from(PROOF_BUCKET).createSignedUploadUrl(path);
    if (error || !data) return jsonError(502, 'Could not start the upload. Please try again.', error);
    return NextResponse.json({ path, upload_url: data.signedUrl });
  } catch (error: any) {
    return jsonError(500, 'Internal server error', error);
  }
}
