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

/**
 * Why a creator and a brand can already message each other, in the creator's
 * words. Only asked once the database has said they are connected
 * (creator_brand_connected, 233); this explains that answer, it never decides
 * it. Uses the CALLER's client, so it can only name their own projects.
 */
export async function connectionReason(supabase: SupabaseClient, brandId: string, creatorId: string): Promise<string | null> {
  const between = (a: string, b: string) =>
    `and(${a}.eq.${brandId},${b}.eq.${creatorId}),and(${a}.eq.${creatorId},${b}.eq.${brandId})`;
  const [projects, pitches, requests] = await Promise.all([
    supabase
      .from('campaign_projects')
      .select('title, status')
      .or(between('owner_user_id', 'counterparty_user_id'))
      .order('created_at', { ascending: false })
      .limit(20),
    supabase
      .from('campaign_applications')
      .select('campaigns!inner(title, business_user_id)')
      .eq('creator_user_id', creatorId)
      .eq('status', 'accepted')
      .eq('campaigns.business_user_id', brandId)
      .limit(1),
    supabase
      .from('collab_requests')
      .select('from_user_id')
      .eq('status', 'accepted')
      .or(between('from_user_id', 'to_user_id'))
      .order('created_at', { ascending: false })
      .limit(1),
  ]);
  const active = projects.data?.find((p) => p.status === 'active');
  if (active) return `You are working together on “${active.title}”.`;
  const done = projects.data?.find((p) => p.status === 'completed');
  if (done) return `You worked together on “${done.title}”.`;
  const pitch = pitches.data?.[0]?.campaigns as unknown as { title: string } | undefined;
  if (pitch) return `They accepted your pitch for “${pitch.title}”.`;
  const request = requests.data?.[0];
  if (request) return request.from_user_id === creatorId ? 'They accepted your request.' : 'You accepted their request.';
  return null;
}

/**
 * The campaign the main button is about. Someone who came from a campaign gets
 * that one and no other, even if they already applied to it.
 */
export function campaignForButton(campaigns: BrandCampaign[], cameFromId: string | undefined, connected: boolean): BrandCampaign | null {
  const cameFrom = campaigns.find((c) => c.id === cameFromId);
  // Connected: the chat is the main thing unless this campaign still needs an answer.
  if (connected) return cameFrom && cameFrom.myStatus !== 'accepted' && cameFrom.myStatus !== 'declined' ? cameFrom : null;
  return cameFrom ?? campaigns.find((c) => !c.myStatus) ?? campaigns[0] ?? null;
}
