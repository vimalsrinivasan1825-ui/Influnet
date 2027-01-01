import { z } from 'zod';
import { adminJson, jsonError, withAdmin } from '@/lib/api';
import { auditAdmin } from '@/lib/admin-audit';
import { askForProof, CheckRefusal, noEmailRoom } from '@/lib/business-check';
import { emailRoom } from '@/lib/email/policy';
import { inQuietHours } from '@/lib/job-runs';
import { enforceRateLimit } from '@/lib/rate-limit';
import { recordOnly } from '@/lib/reminders';

const Body = z.object({
  user_ids: z.array(z.string().uuid()).min(1).max(20),
  /** Only says who would be reached. */
  dry: z.boolean().default(false),
  /** Test accounts are left out unless you ask for them, and then only they are reached. */
  test: z.boolean().default(false),
});

/**
 * Asks businesses for what is still missing, by notification and email. Leaves out
 * the approved, the rejected, those who already sent it, test accounts, and
 * everybody asked in the last 3 days. Email follows each person's own settings.
 * Asks nobody when today's email limit would hold their email back.
 *
 * POST { user_ids, dry?, test? } → { results: [{ user_id, name, left_out?, push, push_reached, mailed }], mail_left, no_room }
 */
export async function POST(req: Request) {
  try {
    const auth = await withAdmin(req);
    if (!auth.ok) return auth.res;
    const limited = await enforceRateLimit(req, { bucket: 'admin:business-ask', limit: 60, windowMs: 600_000, key: auth.user.id });
    if (limited) return limited;
    const parsed = Body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return jsonError(400, 'Choose up to 20 businesses at a time.');
    const { dry, test } = parsed.data;
    if (!dry && !test && inQuietHours()) return jsonError(409, 'It is night in India. Send this between 9 in the morning and 9 in the evening.');
    if (!dry && recordOnly()) return jsonError(409, 'This server does not send messages to people. Nothing was sent.');

    const ids = [...new Set(parsed.data.user_ids)];
    if (test) {
      const { data, error } = await auth.supabase.from('profiles').select('id').in('id', ids).eq('is_test_user', true);
      if (error) throw error;
      if ((data ?? []).length !== ids.length) return jsonError(400, 'Choose only test accounts for a test.');
    }
    // Asking counts for three days, so nobody is asked while their email would be held back.
    const room = test ? null : await emailRoom(auth.supabase);
    if (!dry && room && room.left < ids.length) return jsonError(409, noEmailRoom(room));
    const results = [];
    for (const id of ids) {
      const r = await askForProof(id, { dry, test });
      results.push(r);
      if (!dry && !r.left_out) {
        await auditAdmin({
          actorId: auth.user.id, actorEmail: auth.user.email, action: 'business_proof_asked', targetId: id, targetType: 'business_profile',
          metadata: { push: r.push, push_reached: r.push_reached, mailed: r.mailed, test }, req,
        });
      }
    }
    return adminJson(req, { results, mail_left: room?.left ?? null, no_room: room ? noEmailRoom(room) : null });
  } catch (error) {
    if (error instanceof CheckRefusal) return jsonError(error.status, error.message);
    return jsonError(500, 'Could not ask them. Please try again.', error);
  }
}
