import { z } from 'zod';
import { adminJson, jsonError, withAdmin } from '@/lib/api';
import { auditAdmin } from '@/lib/admin-audit';
import { CheckRefusal, openProof } from '@/lib/business-check';
import { enforceRateLimit } from '@/lib/rate-limit';

const Body = z.object({ user_id: z.string().uuid(), kind: z.enum(['paper', 'photo', 'place']) });

/**
 * Opens one paper, photo or place a business sent. A POST on purpose: it needs "manage"
 * on Approvals, and it is written down who opened what before the link exists.
 *
 * POST { user_id, kind } → { url, label, accuracy_m? }. A file link works for one minute; a place opens in a maps page.
 */
export async function POST(req: Request) {
  try {
    const auth = await withAdmin(req);
    if (!auth.ok) return auth.res;
    // A paper shows an address, and often a phone and an email. Nothing can be blacked out of a picture.
    if (['location', 'phone', 'email'].some((f) => auth.access.hiddenFields.includes(f))) return jsonError(403, 'Papers show an address, a phone or an email, and some of those are hidden from you.');
    const limited = await enforceRateLimit(req, { bucket: 'admin:business-proof', limit: 60, windowMs: 600_000, key: auth.user.id });
    if (limited) return limited;
    const parsed = Body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return jsonError(400, 'Choose what to open.');
    const { user_id, kind } = parsed.data;
    const written = await auditAdmin({
      actorId: auth.user.id, actorEmail: auth.user.email, action: 'business_proof_opened', targetId: user_id, targetType: 'business_profile', metadata: { kind }, req,
    });
    if (!written) return jsonError(503, 'This could not be written in the audit log, so it was not opened. Please try again.');
    return adminJson(req, await openProof(user_id, kind), { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    if (error instanceof CheckRefusal) return jsonError(error.status, error.message);
    return jsonError(500, 'Could not open this file', error);
  }
}
