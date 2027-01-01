import { z } from 'zod';
import { PROOF_KINDS } from '@influnet/core';
import { adminJson, jsonError, withAdmin } from '@/lib/api';
import { auditAdmin } from '@/lib/admin-audit';
import { askForFix, CheckRefusal } from '@/lib/business-check';

const Body = z.object({ user_id: z.string().uuid(), note: z.string().trim().min(5, 'Say what they should change.').max(500), kinds: z.array(z.enum(PROOF_KINDS)).max(5).default([]) });

/**
 * Asks a business for one thing before it can be verified. They get your words by
 * notification and email, and what you picked has to be sent again.
 *
 * POST { user_id, note, kinds? } → { ok }
 */
export async function POST(req: Request) {
  try {
    const auth = await withAdmin(req);
    if (!auth.ok) return auth.res;
    const parsed = Body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return jsonError(400, parsed.error.issues[0]?.message ?? 'Say what they should change.');
    const { user_id, note, kinds } = parsed.data;
    await askForFix(user_id, note, [...new Set(kinds)]);
    await auditAdmin({
      actorId: auth.user.id, actorEmail: auth.user.email, action: 'business_fix_asked', targetId: user_id, targetType: 'business_profile', metadata: { note, kinds }, req,
    });
    return adminJson(req, { ok: true });
  } catch (error) {
    if (error instanceof CheckRefusal) return jsonError(error.status, error.message);
    return jsonError(500, 'Could not send this', error);
  }
}
