import { adminJson, callerClient, jsonError, withAdmin } from '@/lib/api';
import { VERIFICATION_NOTIFICATION } from '@/lib/verification';
import { cached } from '@/lib/admin-cache';
import { chunk, fetchAllRows } from '@/lib/paginate';
import { auditAdmin } from '@/lib/admin-audit';
import { captureServer } from '@/lib/analytics-server';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// GET: escalation queue — checks awaiting a human decision, both roles, newest
// first, with the AI score/reason and the person's name.
//
// `needs_more_info` belongs in this queue alongside `pending`/`in_review`: it
// used to be excluded, so a creator who genuinely proved ownership (058) but
// scored below the auto-approve bar (verification.ts) never showed up here for
// an admin to look at — the RPC that grants the badge (admin_decide_verification,
// 086) was reachable and correctly gated on ownership, but nothing surfaced the
// person it was gated FOR. `rejected` stays out; that is a resolved terminal
// state, not an open one.
//
// `verification_checks` is an append-only audit log by design — submit_verification
// (055) inserts a fresh row on every "Run verification" click and never closes the
// old one, on purpose, so the AI's reasoning history survives. That is correct for
// the audit trail; it is wrong for a QUEUE, which showed one card per row and so
// showed the same person three times over for clicking the button three times.
// `?user_id=` answers for one person, for the review card on their page.
// One card per person: dedupe to each user's newest row, and surface how many
// open attempts are behind it instead of repeating the whole card per attempt.
export async function GET(req: Request) {
  try {
    const auth = await withAdmin(req);
    if (!auth.ok) return auth.res;
    const { supabase } = auth;

    const onlyUser = new URL(req.url).searchParams.get('user_id');
    if (onlyUser && !UUID_RE.test(onlyUser)) return jsonError(400, 'user_id is not valid');

    let query = supabase
      .from('verification_checks')
      .select(`
        id, user_id, role, status, ai_score, ai_reason, ai_signals, created_at,
        profile:profiles!inner(id, name, email, phone, location, verification_status, created_at)
      `)
      .in('status', ['pending', 'in_review', 'needs_more_info'])
      .order('created_at', { ascending: false });
    if (onlyUser) query = query.eq('user_id', onlyUser);
    const { data: checks, error } = await query;

    if (error) throw error;

    // Rows arrive newest-first, so the first time a user_id is seen IS their
    // latest check — collapse to that one and count the rest as prior attempts.
    //
    // Inclusion is decided by profile.verification_status, the CURRENT truth —
    // not by this row's own status. admin_decide_verification() (086) only ever
    // closes the single newest open check when it resolves someone; it has no
    // reason to touch older stacked duplicates left behind by repeat "Run
    // verification" clicks. Filtering on the check row's own status would let
    // one of those untouched duplicates resurrect an already-resolved person
    // right back into the queue. The profile is already joined in below, so
    // this costs nothing extra.
    const OPEN = new Set(['pending', 'in_review', 'needs_more_info']);
    const allRows = ((checks || []) as any[]).filter((c) => OPEN.has(c.profile?.verification_status));
    const latestByUser = new Map<string, any>();
    const openAttempts = new Map<string, number>();
    for (const c of allRows) {
      openAttempts.set(c.user_id, (openAttempts.get(c.user_id) ?? 0) + 1);
      if (!latestByUser.has(c.user_id)) latestByUser.set(c.user_id, c);
    }
    const rows = [...latestByUser.values()];

    // Attach the role-specific signup details (Instagram handle, niche, company,
    // GST, etc.) so an admin can verify against everything the user provided —
    // not just their name/email. Fetched in two lookups and merged by user_id.
    const userIds = [...new Set(rows.map((c) => c.user_id))];
    let inflMap = new Map<string, any>();
    let bizMap = new Map<string, unknown>();
    const ownershipSet = new Set<string>();
    if (userIds.length > 0) {
      const [{ data: infl }, { data: biz }] = await Promise.all([
        supabase
          .from('influencer_profiles')
          .select(
            'user_id, username, instagram_handle, youtube_handle, tiktok_handle, niche, city, state, instagram_followers, youtube_subscribers, is_verified'
          )
          .in('user_id', userIds),
        supabase
          .from('business_profiles')
          .select(
            'user_id, company_name, industry, business_type, website, city, state, gst_number, team_size, approval_status'
          )
          .in('user_id', userIds),
      ]);
      inflMap = new Map((infl || []).map((r: any) => [r.user_id, r]));
      bizMap = new Map((biz || []).map((r: any) => [r.user_id, r]));

      // Same gate admin_decide_verification() enforces server-side (086) — read
      // here too so the queue can show it up front instead of the admin finding
      // out by clicking Verify and reading the exception.
      const { data: claims } = await supabase
        .from('social_account_claims')
        .select('user_id, handle')
        .eq('platform', 'instagram')
        .eq('status', 'verified')
        .in('user_id', userIds);
      for (const c of claims ?? []) {
        const ip = inflMap.get((c as any).user_id);
        if (ip && (ip.instagram_handle ?? '').trim().toLowerCase() === (c as any).handle) {
          ownershipSet.add((c as any).user_id);
        }
      }
    }

    const queue = rows.map((c) => ({
      ...c,
      influencer: inflMap.get(c.user_id) ?? null,
      business: bizMap.get(c.user_id) ?? null,
      ownershipVerified: c.role === 'influencer' ? ownershipSet.has(c.user_id) : null,
      openAttempts: openAttempts.get(c.user_id) ?? 1,
    }));

    if (new URL(req.url).searchParams.get('include') !== 'creators') return adminJson(req, { queue });
    const queued = new Set(queue.map((q) => q.user_id));
    const creators = await cached('creators', () => allCreators(supabase));
    return adminJson(req, { queue, creators: creators.filter((c) => !queued.has(c.user_id)) });
  } catch (error) {
    return jsonError(500, 'Could not load verification requests', error);
  }
}

/**
 * Every real creator, asked for verification or not. The queue above only holds
 * people who pressed "Run verification", so on its own it hides the rest.
 */
async function allCreators(supabase: any) {
  const { rows: profiles } = await fetchAllRows<any>((from, to) =>
    supabase
      .from('profiles')
      .select('id, name, email, phone, location, created_at, verification_status')
      .eq('role', 'influencer')
      .eq('is_test_user', false)
      .order('created_at', { ascending: false })
      .order('id')
      .range(from, to),
  );
  const details = new Map<string, any>();
  const proven = new Set<string>();
  for (const ids of chunk(profiles.map((p) => p.id as string), 150)) {
    const [inf, claims] = await Promise.all([
      supabase
        .from('influencer_profiles')
        .select('user_id, username, instagram_handle, youtube_handle, niche, instagram_followers, youtube_subscribers')
        .in('user_id', ids),
      supabase.from('social_account_claims').select('user_id').eq('status', 'verified').in('user_id', ids),
    ]);
    if (inf.error) throw inf.error;
    if (claims.error) throw claims.error;
    for (const r of inf.data ?? []) details.set(r.user_id, r);
    // The same test admin_decide_verification() applies before it says yes.
    for (const r of claims.data ?? []) proven.add(r.user_id);
  }
  return profiles.map((p) => ({
    user_id: p.id as string,
    profile: p,
    influencer: details.get(p.id) ?? null,
    ownershipProven: proven.has(p.id),
  }));
}

const VALID = ['verified', 'rejected', 'needs_more_info'] as const;

// PATCH: resolve an escalation. Admin can verify, reject, or ask for more info.
//
// This uses the CALLER'S client, not the service-role one the GET needs. The
// work is done by admin_decide_verification(), a SECURITY DEFINER routine that
// guards itself with is_admin() — and is_admin() resolves auth.uid() from the
// JWT. A service-role client has no auth.uid(), so that guard saw NULL and
// failed every decision with "Admin only". Business approvals were unaffected
// only because they go through a plain table update on a different route.
export async function PATCH(req: Request) {
  try {
    // withAdmin, not withAuth: this must ask for the second factor and the
    // Approvals section like every other admin write.
    const auth = await withAdmin(req);
    if (!auth.ok) return auth.res;
    const { user } = auth;
    const supabase = callerClient(req);

    const body = await req.json();
    const { user_id, status, notes } = body as { user_id?: string; status?: string; notes?: string };

    if (!user_id || !status) {
      return adminJson(req, { error: 'user_id and status are required' }, { status: 400 });
    }
    if (!VALID.includes(status as (typeof VALID)[number])) {
      return adminJson(req, { error: `status must be one of ${VALID.join(', ')}` }, { status: 400 });
    }

    if (status === 'verified') {
      // The database would keep the badge off and still send "you are verified".
      const { data: hold } = await auth.supabase.from('verified_holds').select('user_id').eq('user_id', user_id).maybeSingle();
      if (hold) {
        return adminJson(req, { error: 'An admin removed this badge. Use “Give Verified back” on their page.' }, { status: 409 });
      }
    }

    const { data: was } = await auth.supabase.from('profiles').select('verification_status').eq('id', user_id).maybeSingle();

    const notif = VERIFICATION_NOTIFICATION[status as keyof typeof VERIFICATION_NOTIFICATION];
    const { data, error } = await supabase.rpc('admin_decide_verification', {
      p_user_id: user_id,
      p_status: status,
      p_notes: notes ?? null,
      p_notif_type: notif.type,
      p_notif_title: notif.title,
      p_notif_body: notif.body,
    });
    if (error) throw error;

    // A decision that is not "verified" must also take the creator's tick: the
    // badge is stored in two places and the database function changes one.
    if (status !== 'verified') {
      await auth.supabase.from('influencer_profiles').update({ is_verified: false }).eq('user_id', user_id).eq('is_verified', true);
    }

    await auditAdmin({
      actorId: user.id, actorEmail: user.email, action: 'verification_decided',
      targetId: user_id, targetType: 'profile',
      metadata: { status, before: was?.verification_status ?? null, notes: notes ?? null }, req,
    });

    // Attributed to the CREATOR, not the admin: it is their funnel step. No
    // `req` — the admin's platform says nothing about the creator's.
    if (status === 'verified') captureServer('verification_granted', user_id, { via: 'admin' });

    return adminJson(req, { result: data });
  } catch (error) {
    return jsonError(500, 'Could not update this verification request', error);
  }
}
