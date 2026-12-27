import type { SupabaseClient } from '@supabase/supabase-js';

/** A brand's live campaign, as the creator reading the brand's page sees it. */
export interface BrandCampaign {
  id: string;
  title: string;
  expiresAt: string | null;
  /** The creator's own pitch, or null when they have not applied. */
  myStatus: 'applied' | 'shortlisted' | 'accepted' | 'declined' | null;
}

/**
 * So the brand's page can offer "Apply" instead of a message button. Uses the
 * CALLER's client: RLS decides which campaigns they may see, and returns only
 * their own applications. A failure means no list, never a broken page.
 */
export async function brandCampaigns(supabase: SupabaseClient, brandId: string, creatorId: string): Promise<BrandCampaign[]> {
  const { data: rows, error } = await supabase
    .from('campaigns')
    .select('id, title, expires_at')
    .eq('business_user_id', brandId)
    .eq('status', 'live')
    .order('published_at', { ascending: false })
    .limit(10);
  if (error || !rows?.length) return [];
  const { data: mine } = await supabase
    .from('campaign_applications')
    .select('campaign_id, status')
    .eq('creator_user_id', creatorId)
    .in('campaign_id', rows.map((r) => r.id));
  const status = new Map((mine ?? []).map((a) => [a.campaign_id, a.status]));
  return rows.map((r) => {
    const s = status.get(r.id);
    return {
      id: r.id,
      title: r.title,
      expiresAt: r.expires_at,
      myStatus: s === 'applied' || s === 'shortlisted' || s === 'accepted' || s === 'declined' ? s : null,
    };
  });
}
