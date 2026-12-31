/**
 * POST /api/campaigns/[id]/applications → { application }
 * GET  /api/campaigns/[id]/applications → { applications }
 * PATCH /api/campaigns/[id]/applications/[appId] → { application }
 *
 * Envelope: `application` on single, `applications` on list.
 */
import { NextResponse } from 'next/server';
import { hiddenFromViewer } from '@/lib/test-accounts';
import { creatorsLevelUp } from '@/lib/level-up';
import { applicantCards } from '@/lib/campaign-applicants';
import { notifyUser } from '@/lib/notify';
import { z } from 'zod';
import { LOCKED_MESSAGE } from '@influnet/core';
import { isInstagramLocked } from '@/lib/creator-setup';
import { withAuth, jsonError } from '@/lib/api';
import { enforceRateLimit } from '@/lib/rate-limit';
import { requireWeeklyQuota, releaseWeeklyQuota } from '@/lib/entitlements';

const ApplySchema = z.object({
  pitch: z.string().trim().min(10).max(2000),
  proposed_rate: z.number().nonnegative().optional(),
});

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const auth = await withAuth(req);
    if (!auth.ok) return auth.res;
    const { supabase, user } = auth;
    const { id: campaignId } = await context.params;

    // Only the campaign owner can see all applications
    const { data: campaign } = await supabase
      .from('campaigns')
      .select('business_user_id')
      .eq('id', campaignId)
      .maybeSingle();

    // Hidden from everyone but its owner once it closes. An applicant can still
    // read their own row, so that is not a 404 here.
    const isOwner = campaign?.business_user_id === user.id;

    let query = supabase
      .from('campaign_applications')
      .select(`
        *,
        creator:profiles!campaign_applications_creator_user_id_fkey(id, name, role)
      `)
      .eq('campaign_id', campaignId)
      .order('created_at', { ascending: false });

    if (!isOwner) {
      // Non-owners can only see their own application
      query = query.eq('creator_user_id', user.id);
    }

    const { data: applications, error } = await query;
    if (error) return jsonError(500, 'Failed to fetch applications', error);

    // Applicants who are test accounts (migration 212) stay out of a real brand's list.
    const list = (applications ?? []) as any[];
    const hiddenTest = await hiddenFromViewer(user.id, list.map((a) => a.creator_user_id ?? a.creator?.id));
    const shown = list.filter((a) => !hiddenTest.has(a.creator_user_id ?? a.creator?.id));
    // Level, badges, rating and usual reply time beside each applicant, for the
    // brand choosing between them. `level_up` is absent while the game is off.
    const ids = shown.map((a) => a.creator_user_id);
    const [levels, cards] = isOwner ? await Promise.all([creatorsLevelUp(ids), applicantCards(user.id, ids)]) : [new Map(), new Map()];
    return NextResponse.json({
      applications: shown.map((a) => ({
        ...a,
        ...(levels.has(a.creator_user_id) ? { level_up: levels.get(a.creator_user_id) } : {}),
        ...(cards.has(a.creator_user_id) ? { applicant: cards.get(a.creator_user_id) } : {}),
      })),
    });
  } catch (error: any) {
    return jsonError(500, 'Internal server error', error);
  }
}

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const auth = await withAuth(req);
    if (!auth.ok) return auth.res;
    const { supabase, user, role } = auth;
    const { id: campaignId } = await context.params;

    // Only creators can apply
    if (role !== 'influencer') {
      return jsonError(403, 'Only creator accounts can apply to campaigns');
    }

    // Rate limit: per creator per week
    const limited = await enforceRateLimit(req, {
      bucket: 'campaigns:apply',
      limit: 10,
      windowMs: 7 * 24 * 60 * 60 * 1000,
      key: user.id,
    });
    if (limited) return limited;

    // Campaign must be live and not expired
    const { data: campaign } = await supabase
      .from('campaigns')
      .select('id, title, status, expires_at, business_user_id')
      .eq('id', campaignId)
      .maybeSingle();

    if (!campaign) return jsonError(404, 'Campaign not found');
    if (campaign.status !== 'live') {
      return jsonError(400, 'This campaign is not accepting applications');
    }
    if (campaign.expires_at && new Date(campaign.expires_at) < new Date()) {
      return jsonError(400, 'This campaign has expired');
    }

    // Cannot apply to own campaign
    if (campaign.business_user_id === user.id) {
      return jsonError(400, 'You cannot apply to your own campaign');
    }
    if (await isInstagramLocked(user.id)) {
      return NextResponse.json({ error: LOCKED_MESSAGE, reason: 'instagram_locked' }, { status: 403 });
    }

    const parsed = ApplySchema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Validation failed', details: parsed.error.format() },
        { status: 400 },
      );
    }

    // A duplicate application must be refused as a duplicate, not as "you're
    // out of quota" — a creator who has already applied and is at their
    // weekly limit would otherwise be told the wrong thing when clicking
    // Apply a second time on the same campaign by mistake. This is a read,
    // not a write, so checking it before the quota consumption doesn't
    // violate requireWeeklyQuota's own "consume immediately before the
    // write" rule — the actual write is still the insert below.
    const { data: existingApp } = await supabase
      .from('campaign_applications')
      .select('id')
      .eq('campaign_id', campaignId)
      .eq('creator_user_id', user.id)
      .maybeSingle();
    if (existingApp) {
      return jsonError(409, 'You have already applied to this campaign');
    }

    // Weekly plan quota — separate from the rate limit above, which is an
    // abuse guard (a fixed ceiling for everyone) rather than a plan gate.
    // Consumes a unit atomically immediately before the write, per the
    // convention documented on requireWeeklyQuota.
    const quotaBlocked = await requireWeeklyQuota(
      auth,
      'campaigns.apply',
      'applications_week',
      'You have used all your campaign applications for this week. Upgrade to Pro for unlimited applications.',
    );
    if (quotaBlocked) return quotaBlocked;

    const { data: application, error } = await supabase
      .from('campaign_applications')
      .insert({
        campaign_id: campaignId,
        creator_user_id: user.id,
        pitch: parsed.data.pitch,
        proposed_rate: parsed.data.proposed_rate ?? null,
      })
      .select()
      .single();

    if (error) {
      // The write didn't happen — give the quota unit back so a rejected
      // duplicate or a race against expiry doesn't cost a real application.
      await releaseWeeklyQuota(auth, 'applications_week');
      if (error.code === '23505') {
        return jsonError(409, 'You have already applied to this campaign');
      }
      if (error.message?.includes('recipient_unavailable')) {
        return jsonError(409, 'This campaign is not available right now.');
      }
      return jsonError(500, 'Failed to submit application', error);
    }

    // The brand had no other way to know: nothing was sent when somebody applied.
    const { data: me } = await supabase.from('profiles').select('name').eq('id', user.id).maybeSingle();
    await notifyUser({
      userId: campaign.business_user_id,
      type: 'collab_request',
      title: `${me?.name?.trim() || 'A creator'} applied`,
      body: `Read their pitch for “${campaign.title}”.`,
      link: `/dashboard/campaigns/${campaignId}`,
    });

    return NextResponse.json({ application }, { status: 201 });
  } catch (error: any) {
    return jsonError(500, 'Internal server error', error);
  }
}
