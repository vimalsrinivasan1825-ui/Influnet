import { adminJson, jsonError, withAdmin } from '@/lib/api';
import { cached } from '@/lib/admin-cache';
import { auditAdmin } from '@/lib/admin-audit';
import { BUSINESS_CHECK_LINK, checksForTeam, giveBadge } from '@/lib/business-check';
import { notifyUser } from '@/lib/notify';

// GET all business profiles (for admin review)
export async function GET(req: Request) {
  try {
    const auth = await withAdmin(req);
    if (!auth.ok) return auth.res;
    const { supabase } = auth;

    // Fetch all business profiles with their user profiles
    const { data: businesses, error } = await cached<{ data: unknown; error: unknown }>('businesses', async () => await supabase
      .from('business_profiles')
      .select(`
        user_id, company_name, industry, business_type, approval_status,
        created_at, gst_number, website, instagram_handle, facebook_handle, linkedin_handle, registered_address, city, state, marketing_budget,
        profile:profiles!inner(id, name, email, phone, location, created_at, is_test_user)
      `)
      .order('created_at', { ascending: false })
      .then(async (res: { data: any[] | null; error: unknown }) => {
        // A failed read must not be kept as the answer for the next half minute.
        if (res.error) throw res.error;
        // What they sent to be checked, and until when we promised an answer (migration 301).
        const checks = await checksForTeam((res.data ?? []).map((b) => b.user_id));
        return { data: (res.data ?? []).map((b) => ({ ...b, check: checks.get(b.user_id) ?? null })), error: null };
      }));

    if (error) throw error;

    return adminJson(req, { businesses: businesses || [] });
  } catch (error) {
    return jsonError(500, 'Could not load businesses', error);
  }
}

// PATCH to approve/reject a business account
export async function PATCH(req: Request) {
  try {
    const auth = await withAdmin(req);
    if (!auth.ok) return auth.res;
    const { supabase, user } = auth;

    const body = await req.json();
    // `reason` is optional and is shown to them on a rejection. `sent_at` is the
    // check you were looking at: if they have changed it since, nothing is decided.
    const { user_id, approval_status, sent_at } = body;
    const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 500) || null : null;

    if (!user_id || !approval_status) {
      return adminJson(req, { error: 'user_id and approval_status are required' }, { status: 400 });
    }

    if (!['approved', 'rejected'].includes(approval_status)) {
      return adminJson(req, { error: 'approval_status must be "approved" or "rejected"' }, { status: 400 });
    }

    const { data: was } = await supabase.from('business_profiles').select('approval_status').eq('user_id', user_id).maybeSingle();

    const { data: check, error: checkError } = await supabase.from('business_checks').select('status, sent_at').eq('user_id', user_id).maybeSingle();
    if (checkError) throw checkError;
    if (typeof sent_at === 'string' && (check?.status !== 'sent' || Date.parse(check.sent_at) !== Date.parse(sent_at))) {
      return adminJson(req, { error: 'They changed what they sent while you were looking. Refresh and look again.' }, { status: 409 });
    }

    const { data: updated, error } = await supabase
      .from('business_profiles')
      .update({ approval_status, updated_at: new Date().toISOString() })
      .eq('user_id', user_id)
      .select()
      .single();

    if (error) throw error;

    await auditAdmin({
      actorId: user.id, actorEmail: user.email, action: 'business_approval_changed',
      targetId: user_id, targetType: 'business_profile',
      metadata: { approval_status, before: was?.approval_status ?? null, reason, had_sent_proof: check?.status === 'sent' }, req,
    });

    const approved = approval_status === 'approved';
    // Somebody looked at real proof, so creators see the tick. Approving without any stays what it was.
    if (approved && check?.status === 'sent') await giveBadge(user_id);

    // Tell them, once for each real change and not for a second press.
    if (was?.approval_status !== approval_status || check?.status === 'sent') {
      const day = new Date().toISOString().slice(0, 10);
      await notifyUser({
        userId: user_id,
        type: 'verification',
        title: approved ? 'Your business is verified' : 'We could not verify your business',
        body: approved ? 'You can now post campaigns, shortlist creators and start your projects.' : reason ?? 'Send a registration paper or other details and we will look again.',
        link: BUSINESS_CHECK_LINK,
        email: {
          templateId: approved ? 'business_approved' : 'business_rejected',
          dedupeKey: `business_${approval_status}:${user_id}:${check?.sent_at ?? day}`,
          data: {
            businessName: (updated as { company_name?: string } | null)?.company_name || 'Your business',
            reason,
            dashboardUrl: approved ? '/dashboard' : BUSINESS_CHECK_LINK,
          },
        },
      });
    }

    return adminJson(req, { business: updated });
  } catch (error) {
    return jsonError(500, 'Could not update this business', error);
  }
}
