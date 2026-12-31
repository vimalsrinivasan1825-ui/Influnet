import { randomUUID } from 'node:crypto';
import { adminJson, jsonError, withAdmin } from '@/lib/api';
import { COLLAB_IMAGES } from '@/lib/collab-copy';

const MAX_BYTES = 1024 * 1024;

/** What the file really is, by its own first bytes. */
function kindOf(b: Uint8Array): { ext: string; type: string } | null {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { ext: 'jpg', type: 'image/jpeg' };
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return { ext: 'png', type: 'image/png' };
  const tag = (at: number) => String.fromCharCode(...b.slice(at, at + 4));
  return tag(0) === 'RIFF' && tag(8) === 'WEBP' ? { ext: 'webp', type: 'image/webp' } : null;
}

/**
 * POST (body: the picture itself) → { url }. The page shrinks it first. The address is
 * random and never reused, so phones and the CDN keep it for a year.
 */
export async function POST(req: Request) {
  try {
    const auth = await withAdmin(req);
    if (!auth.ok) return auth.res;
    if (Number(req.headers.get('content-length') ?? 0) > MAX_BYTES) return jsonError(413, 'This picture is too large.');
    const bytes = new Uint8Array(await req.arrayBuffer());
    if (bytes.length > MAX_BYTES) return jsonError(413, 'This picture is too large.');
    const kind = kindOf(bytes);
    if (!kind) return jsonError(400, 'Choose a JPG, PNG or WebP picture.');
    const files = auth.supabase.storage.from(COLLAB_IMAGES);
    const path = `first-collab/${randomUUID()}.${kind.ext}`;
    const { error } = await files.upload(path, bytes, { contentType: kind.type, cacheControl: '31536000' });
    if (error) return jsonError(502, 'Could not upload this picture. Please try again.', error);
    return adminJson(req, { url: files.getPublicUrl(path).data.publicUrl }, { status: 201 });
  } catch (error) {
    return jsonError(500, 'Could not upload this picture', error);
  }
}
