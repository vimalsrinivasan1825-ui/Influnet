/**
 * What an admin can do to one account (migration 269): suspend and lift, take
 * Verified away and give it back, sign them out everywhere, send the normal
 * password reset mail. Every change needs a reason and is written to the audit
 * log with what it was before and after.
 *
 * GET  → { account }
 * POST { action, reason, ends_at? } → { account, note? }
 */
import { z } from 'zod';
import { adminJson, hiddenAdminFor, jsonError, withAdmin } from '@/lib/api';
import { auditAdmin, type AdminAction } from '@/lib/admin-audit';
import { bustSuspensions } from '@/lib/suspension';
import { setChatBan } from '@/lib/stream';
import { originFromHeaders } from '@/lib/site';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ACTIONS = ['suspend', 'lift', 'remove_verified', 'restore_verified', 'sign_out', 'password_reset'] as const;
type Action = (typeof ACTIONS)[number];

const Body = z.object({
  action: z.enum(ACTIONS),
  reason: z.string().trim().min(3).max(500),
  ends_at: z.string().datetime({ offset: true }).nullish(),
});

const AUDIT: Record<Action, AdminAction> = {
  suspend: 'account_suspended',
  lift: 'account_suspension_lifted',
  remove_verified: 'verified_removed',
  restore_verified: 'verified_restored',
  sign_out: 'user_signed_out',
  password_reset: 'password_reset_sent',
};

/** What the database says no with, in words for the screen. */
const REFUSALS: Record<string, [number, string]> = {
  user_not_found: [404, 'No such account.'],
  protected_account: [403, 'Team accounts are handled on the Team page, and you cannot do this to yourself.'],
  bad_end_date: [400, 'The end date must be in the future.'],
  already_suspended: [409, 'This account is already suspended.'],
  not_suspended: [409, 'This account is not suspended.'],
  not_verified: [409, 'This account is not Verified.'],
  not_held: [409, 'No admin removed the badge, so there is nothing to give back.'],
  no_proof: [409, 'Their Instagram is not proven any more, so Verified cannot be given.'],
  link_paused: [409, 'Verified is paused because the Influnet link left their Instagram bio. It returns when the link is back.'],
};

async function readAccount(req: Request, db: any, id: string) {
  const { data: profile } = await db
    .from('profiles')
    .select('id, role, is_super_admin, email, verified_badge')
    .eq('id', id)
    .maybeSingle();
  if (!profile) return null;

  const [{ data: suspensions }, { data: hold }, { data: link }] = await Promise.all([
    db.from('account_suspensions')
      .select('reason, created_by, created_at, ends_at, lifted_at, lifted_by, lift_reason')
      .eq('user_id', id)
      .order('created_at', { ascending: false })
      .limit(20),
    db.from('verified_holds').select('reason, removed_by, removed_at').eq('user_id', id).maybeSingle(),
    db.from('instagram_link_status').select('paused_at').eq('user_id', id).maybeSingle(),
  ]);

  const people = [...new Set(
    [...(suspensions ?? []).flatMap((s: any) => [s.created_by, s.lifted_by]), hold?.removed_by].filter(Boolean),
  )];
  const { data: names } = people.length
    ? await db.from('profiles').select('id, name').in('id', people)
    : { data: [] };
  const hidden = hiddenAdminFor(req)?.id;
  const who = (uid: string | null) =>
    hidden && uid === hidden ? 'Influnet team' : (names ?? []).find((n: any) => n.id === uid)?.name ?? null;

  const history = (suspensions ?? []).map((s: any) => ({
    reason: s.reason,
    by: who(s.created_by),
    created_at: s.created_at,
    ends_at: s.ends_at,
    lifted_at: s.lifted_at,
    lifted_by: who(s.lifted_by),
    lift_reason: s.lift_reason,
  }));
  const now = Date.now();
  return {
    role: profile.role as string,
    email: (profile.email as string | null) ?? null,
    protected: profile.role === 'admin' || profile.is_super_admin === true,
    suspension: history.find((s: any) => !s.lifted_at && (!s.ends_at || Date.parse(s.ends_at) > now)) ?? null,
    history,
    verified: {
      badge: profile.verified_badge === true,
      removed: hold ? { reason: hold.reason, by: who(hold.removed_by), at: hold.removed_at } : null,
      /** The 258 pause, which is not an admin's removal and lifts itself. */
      paused_for_link: !!link?.paused_at,
    },
  };
}

export async function GET(req: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const auth = await withAdmin(req);
    if (!auth.ok) return auth.res;
    const { id } = await context.params;
    if (!UUID_RE.test(id)) return jsonError(400, 'Not a valid account id');
    const account = await readAccount(req, auth.supabase, id);
    if (!account) return jsonError(404, 'No such account.');
    return adminJson(req, { account });
  } catch (error) {
    return jsonError(500, 'Could not load this account', error);
  }
}

export async function POST(req: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const auth = await withAdmin(req);
    if (!auth.ok) return auth.res;
    const { supabase: db, user } = auth;
    const { id } = await context.params;
    if (!UUID_RE.test(id)) return jsonError(400, 'Not a valid account id');

    const parsed = Body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return jsonError(400, 'Say what to do and give a reason of at least 3 letters.');
    const { action, reason } = parsed.data;
    const endsAt = parsed.data.ends_at ?? null;

    const before = await readAccount(req, db, id);
    if (!before) return jsonError(404, 'No such account.');
    if (before.protected || id === user.id) {
      return jsonError(...REFUSALS.protected_account);
    }

    let note: string | undefined;
    let error: { message: string } | null = null;
    if (action === 'suspend') {
      ({ error } = await db.rpc('admin_suspend_account', { p_user: id, p_reason: reason, p_ends_at: endsAt, p_by: user.id }));
    } else if (action === 'lift') {
      ({ error } = await db.rpc('admin_lift_suspension', { p_user: id, p_reason: reason, p_by: user.id }));
    } else if (action === 'remove_verified') {
      ({ error } = await db.rpc('admin_remove_verified', { p_user: id, p_reason: reason, p_by: user.id }));
    } else if (action === 'restore_verified') {
      const res = await db.rpc('admin_restore_verified', { p_user: id });
      error = res.error;
      if (res.data === 'released') note = 'The removal is lifted. They had no badge to get back, so they can verify again.';
    } else if (action === 'sign_out') {
      ({ error } = await db.rpc('admin_sign_out_user', { p_user: id }));
      note = 'Signed out. An open screen can keep working for up to five minutes.';
    } else {
      if (!before.email) return jsonError(409, 'This account has no email address.');
      ({ error } = await db.auth.resetPasswordForEmail(before.email, { redirectTo: `${originFromHeaders(req.headers)}/reset-password` }));
      note = 'The usual password reset email was sent.';
    }
    if (error) {
      const known = Object.keys(REFUSALS).find((k) => error!.message.includes(k));
      if (known) return jsonError(...REFUSALS[known]);
      throw new Error(error.message);
    }

    if (action === 'suspend' || action === 'lift') {
      bustSuspensions();
      const minutes = endsAt ? Math.max(1, Math.ceil((Date.parse(endsAt) - Date.now()) / 60_000)) : null;
      const chat = await setChatBan(id, action === 'suspend' ? { minutes } : null);
      if (action === 'suspend' && !chat) note = 'Suspended. They have no chat to switch off.';
    }

    const after = await readAccount(req, db, id);
    const state = (a: typeof after) => a && { suspended: !!a.suspension, verified: a.verified.badge, removed: !!a.verified.removed };
    await auditAdmin({
      actorId: user.id,
      actorEmail: user.email,
      action: AUDIT[action],
      targetId: id,
      targetType: 'profile',
      metadata: { reason, ...(endsAt ? { ends_at: endsAt } : {}), before: state(before), after: state(after) },
      req,
    });

    return adminJson(req, { account: after, note });
  } catch (error) {
    return jsonError(500, 'Could not change this account', error);
  }
}
