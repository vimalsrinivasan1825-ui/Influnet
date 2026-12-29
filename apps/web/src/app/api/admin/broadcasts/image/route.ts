import { randomUUID } from 'node:crypto';
import { adminJson, jsonError, withAdmin } from '@/lib/api';

const BUCKET = 'broadcast-images';
const MAX_BYTES = 1024 * 1024;

/**
 * POST /api/admin/broadcasts/image  (body: the JPEG itself) → { url }
 *
 * The composer shrinks the picture in the browser first (lib/broadcast-image.ts),
 * because every phone downloads this file. The address is random and never
 * reused, so phones and the CDN may keep it for a year.
 */
export async function POST(req: Request) {
  try {
    const auth = await withAdmin(req);
    if (!auth.ok) return auth.res;
    if (Number(req.headers.get('content-length') ?? 0) > MAX_BYTES) return jsonError(413, 'This picture is too large.');
    const bytes = new Uint8Array(await req.arrayBuffer());
    if (bytes.length > MAX_BYTES) return jsonError(413, 'This picture is too large.');
    // The file's own first bytes, not what the request says it is.
    if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) return jsonError(400, 'Choose a JPG, PNG or WebP picture.');

    const path = `${randomUUID()}.jpg`;
    const { error } = await auth.supabase.storage.from(BUCKET)
      .upload(path, bytes, { contentType: 'image/jpeg', cacheControl: '31536000' });
    if (error) return jsonError(502, 'Could not upload this picture. Please try again.', error);
    return adminJson(req, { url: auth.supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl }, { status: 201 });
  } catch (error) {
    return jsonError(500, 'Could not upload this picture', error);
  }
}
