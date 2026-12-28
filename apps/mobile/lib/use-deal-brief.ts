/** Looks up what lib/deal-brief.ts needs to draft the terms of the open chat. */
import { useEffect, useState } from 'react';
import { endpoints } from './api';
import { pickBrief, type BriefCampaign, type BriefRequest, type DealBrief } from './deal-brief';
import { supabase } from './supabase';

type Row = Omit<BriefCampaign, 'rate' | 'acceptedAt'> & { business_user_id?: string; business_user?: { id: string } | null };
type Applied = Row & { my_application?: { status: string; proposed_rate: number | null; created_at: string } };

/** Campaigns between these two that ended in a yes. Empty when it cannot be read. */
export async function acceptedCampaigns(me: string, them: string, theyAreCreator: boolean): Promise<BriefCampaign[]> {
  try {
    if (!theyAreCreator) {
      const res = await endpoints.campaigns<{ campaigns: Applied[] }>({ applied: true });
      return (res.ok ? res.data?.campaigns ?? [] : [])
        .filter((c) => c.my_application?.status === 'accepted' && (c.business_user?.id ?? c.business_user_id) === them)
        .map((c) => ({ ...c, rate: c.my_application!.proposed_rate, acceptedAt: c.my_application!.created_at }));
    }
    // No API route answers "which of my campaigns did this creator get".
    const { data } = await supabase
      .from('campaign_applications')
      .select('proposed_rate, resolved_at, created_at, campaign:campaigns!inner(id, title, description, deliverables, delivery_by, budget_min, budget_max, business_user_id)')
      .eq('creator_user_id', them)
      .eq('status', 'accepted')
      .eq('campaign.business_user_id', me)
      .order('resolved_at', { ascending: false })
      .limit(10);
    return ((data ?? []) as unknown as { proposed_rate: number | null; resolved_at: string | null; created_at: string; campaign: Row }[])
      .map((a) => ({ ...a.campaign, rate: a.proposed_rate, acceptedAt: a.resolved_at ?? a.created_at }));
  } catch {
    return [];
  }
}

/** Longest wait for the campaign before the request's own words will do. */
const LOOKUP_MS = 4_000;

interface DealLike {
  other_user_id?: string | null;
  partner?: { id: string; role?: string | null } | null;
  requests?: BriefRequest[];
  projects?: { created_at?: string | null }[];
  viewer?: { can_propose?: boolean };
}

/** undefined while it is being looked up, null when nothing was said yet. */
export function useDealBrief(deal: DealLike | null, me: string | undefined): DealBrief | null | undefined {
  const them = deal?.partner?.id ?? deal?.other_user_id ?? null;
  const role = deal?.partner?.role ?? null;
  const open = !!deal?.viewer?.can_propose && !!them && !!me;
  const [found, setFound] = useState<{ key: string; campaigns: BriefCampaign[] } | null>(null);
  // Asked again when a new request or project changes what the brief could be.
  const key = open ? [me, them, deal?.requests?.[0]?.id, deal?.projects?.length ?? 0].join() : '';

  useEffect(() => {
    if (!key) return;
    let live = true;
    const settle = (campaigns: BriefCampaign[]) => {
      if (live) setFound((now) => (now?.key === key ? now : { key, campaigns }));
    };
    const timer = setTimeout(() => settle([]), LOOKUP_MS);
    void acceptedCampaigns(me!, them!, role === 'influencer').then(settle);
    return () => {
      live = false;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  if (!open) return null;
  if (found?.key !== key) return undefined;
  const newest = (deal!.projects ?? []).map((p) => p.created_at ?? null).filter(Boolean).sort().pop() ?? null;
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  return pickBrief(deal!.requests ?? [], found.campaigns, newest, today);
}
