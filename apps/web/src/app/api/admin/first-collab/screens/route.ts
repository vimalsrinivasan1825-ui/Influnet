import { z } from 'zod';
import { cleanCollabCopy } from '@influnet/core';
import { adminJson, jsonError, withAdmin } from '@/lib/api';
import { auditAdmin } from '@/lib/admin-audit';
import { collabCopyHistory, collabImageBase, publishCollabCopy } from '@/lib/collab-copy';
import { collabTerms } from '@/lib/first-collab';

/**
 * The words and pictures of the first collab (migration 290).
 *
 * GET   → { history, terms }: the newest version first (that one is live), and the
 *         rules the words are filled in with
 * POST  { base, text, art, note? } → { version }: publish. `base` is the version the
 *         editor had open; 409 when somebody else published since.
 */
const Body = z.object({
  base: z.number().int().min(0),
  text: z.record(z.string().max(60), z.string().max(1000)),
  art: z.record(z.string().max(20), z.string().max(400)),
  note: z.string().trim().max(200).optional(),
}).strict();

export async function GET(req: Request) {
  try {
    const auth = await withAdmin(req);
    if (!auth.ok) return auth.res;
    const [history, terms] = await Promise.all([collabCopyHistory(), collabTerms()]);
    return adminJson(req, { history, terms });
  } catch (error) {
    return jsonError(500, 'Could not load the screens', error);
  }
}

export async function POST(req: Request) {
  try {
    const auth = await withAdmin(req);
    if (!auth.ok) return auth.res;
    const parsed = Body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return jsonError(400, parsed.error.issues[0]?.message ?? 'Validation failed');
    const { base, note, ...raw } = parsed.data;
    const { copy, problem } = cleanCollabCopy(raw, collabImageBase(), true);
    if (problem) return jsonError(400, problem);

    const live = (await collabCopyHistory(1))[0]?.version ?? 0;
    if (live !== base || !(await publishCollabCopy(copy, base, note || null, auth.user.id))) {
      return jsonError(409, 'Someone else published while you were editing. Reload to see their version.');
    }
    const version = (await collabCopyHistory(1))[0]!.version;
    await auditAdmin({
      actorId: auth.user.id, actorEmail: auth.user.email, action: 'first_collab_screens_published', targetType: 'first_collab',
      metadata: { version, base, texts: Object.keys(copy.text).length, pictures: Object.keys(copy.art).length, note }, req,
    });
    return adminJson(req, { version }, { status: 201 });
  } catch (error) {
    return jsonError(500, 'Could not publish that', error);
  }
}
