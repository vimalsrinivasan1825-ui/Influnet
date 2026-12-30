// Cloudinary — signed direct uploads. The browser uploads the file straight to
// Cloudinary using a short-lived signature we generate server-side, so the API
// secret never leaves the server and large files don't proxy through us.
//
// Env (server): CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET
// Env (client): NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME (only the cloud name is public)
//
// The app degrades gracefully when unconfigured: uploads are simply disabled.

import crypto from 'crypto';

export function isCloudinaryConfigured(): boolean {
  return Boolean(
    process.env.CLOUDINARY_CLOUD_NAME &&
    process.env.CLOUDINARY_API_KEY &&
    process.env.CLOUDINARY_API_SECRET,
  );
}

export function cloudinaryCloudName(): string {
  return process.env.CLOUDINARY_CLOUD_NAME || '';
}

export function cloudinaryApiKey(): string {
  return process.env.CLOUDINARY_API_KEY || '';
}

// Sign the given upload params (Cloudinary's scheme: sorted `k=v` joined by `&`,
// then the API secret appended, hashed with SHA-1).
export function signCloudinaryParams(params: Record<string, string | number>): string {
  const secret = process.env.CLOUDINARY_API_SECRET || '';
  const toSign = Object.keys(params)
    .sort()
    .map((k) => `${k}=${params[k]}`)
    .join('&');
  return crypto.createHash('sha1').update(toSign + secret).digest('hex');
}

// Folders we allow uploads into, keyed by purpose (client picks a purpose, the
// server decides the actual folder so it can't be spoofed).
export const UPLOAD_FOLDERS: Record<string, string> = {
  stage: 'influnet/project-updates',
  avatar: 'influnet/avatars',
  profile: 'influnet/profile-photos',
  // Screenshots attached to admin issue reports. Admin-only at the API layer
  // (/api/admin/issues), but the signing route itself only checks that the
  // caller is signed in — the folder split is what keeps tester screenshots
  // out of the folders real profile content lives in.
  issue: 'influnet/issue-screenshots',
};

/**
 * Keep our own copy of a picture that lives on another site. Cloudinary fetches
 * it, so our server never opens that address. Null if it could not be copied.
 */
export async function copyImageToCloudinary(sourceUrl: string, purpose: string, userId: string): Promise<string | null> {
  if (!isCloudinaryConfigured() || !UPLOAD_FOLDERS[purpose]) return null;
  const params = {
    allowed_formats: 'jpg,png,webp',
    folder: UPLOAD_FOLDERS[purpose],
    overwrite: 'true',
    // The same picture chosen twice replaces itself.
    public_id: `${userId}/${crypto.createHash('sha256').update(sourceUrl).digest('hex')}`,
    timestamp: Math.floor(Date.now() / 1000),
    transformation: 'c_limit,w_1000,h_1000',
  };
  const form = new FormData();
  for (const [k, v] of Object.entries(params)) form.append(k, String(v));
  form.append('file', sourceUrl);
  form.append('api_key', cloudinaryApiKey());
  form.append('signature', signCloudinaryParams(params));
  try {
    const res = await fetch(`https://api.cloudinary.com/v1_1/${cloudinaryCloudName()}/image/upload`, {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(12_000),
    });
    const data = await res.json();
    return res.ok && typeof data.secure_url === 'string' ? data.secure_url : null;
  } catch {
    return null;
  }
}
