import type { SupabaseClient } from '@supabase/supabase-js';
import { serviceRoleClient } from '@/lib/supabase/service';
import { hiddenFromViewer } from '@/lib/test-accounts';

/**
 * Row security shows a campaign only while it is live, so a creator who applied
 * got "not found" as soon as it closed: no answer to read, no way to the chat.
 * These reads give an applicant (and a creator who saved it) the campaign back.
 *
 * Service role on purpose. Every id below comes from rows the CALLER's own
 * client could read: their own applications and their own saved items.
 */
const SEEN_BY_APPLICANT = ['live', 'closed', 'expired'];

const LIST_COLUMNS = `
  id, title, description, deliverables, platforms, budget_min, budget_max, currency, starts_on,
  delivery_by, applications_close_at, follower_min, follower_max, categories, location, status,
  published_at, expires_at, created_at, business_user_id,
  business_user:profiles!campaigns_business_user_id_fkey(id, name)`;

type Row = Record<string, unknown> & { id: string; business_user_id: string; status: string; expires_at: string | null };

/** The campaign, for a creator with an application of their own to it. */
export async function campaignForApplicant(supabase: SupabaseClient, userId: string, campaignId: string) {
  const { data: mine } = await supabase
    .from('campaign_applications')
    .select('id')
    .eq('campaign_id', campaignId)
    .eq('creator_user_id', userId)
    .maybeSingle();
  if (!mine) return null;
  const [row] = (await readCampaigns(userId, [campaignId])).rows;
  return row ?? null;
}

async function readCampaigns(userId: string, ids: string[]): Promise<{ rows: Row[]; error?: unknown }> {
  const serviceClient = serviceRoleClient();
  if (ids.length === 0) return { rows: [] };
  if (!serviceClient) return { rows: [], error: new Error('no service client') };
  const { data, error } = await serviceClient.from('campaigns').select(LIST_COLUMNS).in('id', ids).in('status', SEEN_BY_APPLICANT);
  if (error) return { rows: [], error };
  const rows = (data ?? []) as unknown as Row[];
  const owners = [...new Set(rows.map((r) => r.business_user_id))];
  const [{ data: blocks, error: unknown }, hidden] = await Promise.all([
    serviceClient.from('user_blocks').select('blocker_id, blocked_id').or(`blocker_id.eq.${userId},blocked_id.eq.${userId}`),
    hiddenFromViewer(userId, owners),
  ]);
  if (unknown) return { rows: [], error: unknown }; // cannot tell who blocked whom, so show nothing
  const apart = new Set((blocks ?? []).flatMap((b) => [String(b.blocker_id), String(b.blocked_id)]));
  return { rows: rows.filter((r) => !apart.has(r.business_user_id) && !hidden.has(r.business_user_id)) };
}

/** Every campaign this creator applied to, newest application first, with where it stands. */
export async function appliedCampaigns(supabase: SupabaseClient, userId: string, from: number, to: number) {
  const { data, error, count } = await supabase
    .from('campaign_applications')
    .select('id, campaign_id, status, proposed_rate, created_at', { count: 'exact' })
    .eq('creator_user_id', userId)
    .order('created_at', { ascending: false })
    .range(from, to);
  if (error) return { error };
  const mine = data ?? [];
  // A read that failed must not reach them as "you applied to nothing".
  const { rows, error: unread } = await readCampaigns(userId, mine.map((a) => a.campaign_id as string));
  if (unread) return { error: unread };
  const byId = new Map(rows.map((r) => [r.id, r]));
  return {
    total: count ?? 0,
    campaigns: mine.flatMap(({ campaign_id, ...application }) => {
      const c = byId.get(campaign_id as string);
      return c ? [{ ...c, my_application: application }] : [];
    }),
  };
}

/** Campaigns this creator saved with the heart, while they are still open. */
export async function savedCampaigns(supabase: SupabaseClient, userId: string, from: number, to: number) {
  const { data, error, count } = await supabase
    .from('saved_items')
    .select('target_id', { count: 'exact' })
    .eq('user_id', userId)
    .eq('kind', 'campaign')
    .order('created_at', { ascending: false })
    .range(from, to);
  if (error) return { error };
  const ids = (data ?? []).map((s) => s.target_id as string);
  // The caller's own client: a saved campaign that closed is gone, as it is on the board.
  const { data: rows, error: failed } = ids.length
    ? await supabase.from('campaigns').select(LIST_COLUMNS).in('id', ids).eq('status', 'live')
    : { data: [], error: null };
  if (failed) return { error: failed };
  const byId = new Map(((rows ?? []) as unknown as Row[]).map((r) => [r.id, r]));
  return { total: count ?? 0, campaigns: ids.flatMap((id) => byId.get(id) ?? []) };
}

/** How many pitches to each of the brand's own campaigns have no answer yet. */
export async function waitingApplicants(supabase: SupabaseClient, brandId: string, campaignIds: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (campaignIds.length === 0) return out;
  const { data } = await supabase
    .from('campaign_applications')
    .select('campaign_id, creator_user_id')
    .in('campaign_id', campaignIds)
    .eq('status', 'applied');
  const rows = data ?? [];
  const hidden = await hiddenFromViewer(brandId, rows.map((r) => r.creator_user_id as string));
  for (const r of rows) {
    if (hidden.has(r.creator_user_id as string)) continue;
    out.set(r.campaign_id as string, (out.get(r.campaign_id as string) ?? 0) + 1);
  }
  return out;
}
