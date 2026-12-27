import { createServerClient } from '@/lib/supabase/server';

/** What a brand sees of a creator who pitched, enough to open their page and write to them. */
export interface ApplicantCard {
  username: string | null;
  avatarUrl: string | null;
  niche: string | null;
  city: string | null;
  /** The newest request from this brand to this creator, if any. */
  requestStatus: string | null;
}

/**
 * Service-role on purpose: `avatar_url` and `city` are outside `authenticated`'s
 * column grants (053). CALLERS MUST ONLY PASS CREATORS WHO APPLIED TO THIS
 * BRAND'S OWN CAMPAIGN. No email, phone or address.
 */
export async function applicantCards(brandId: string, creatorIds: string[]): Promise<Map<string, ApplicantCard>> {
  const out = new Map<string, ApplicantCard>();
  const ids = [...new Set(creatorIds.filter(Boolean))];
  if (!ids.length || !process.env.SUPABASE_SERVICE_ROLE_KEY) return out;
  const serviceClient = createServerClient();
  const [people, requests] = await Promise.all([
    serviceClient.from('influencer_profiles').select('user_id, username, avatar_url, niche, city').in('user_id', ids),
    serviceClient
      .from('collab_requests')
      .select('to_user_id, status, created_at')
      .eq('from_user_id', brandId)
      .in('to_user_id', ids)
      .order('created_at', { ascending: false }),
  ]);
  const latest = new Map<string, string>();
  for (const r of (requests.data ?? []) as unknown as { to_user_id: string; status: string }[]) {
    if (!latest.has(r.to_user_id)) latest.set(r.to_user_id, r.status);
  }
  for (const p of (people.data ?? []) as unknown as {
    user_id: string; username: string | null; avatar_url: string | null; niche: string | null; city: string | null;
  }[]) {
    out.set(p.user_id, {
      username: p.username, avatarUrl: p.avatar_url, niche: p.niche, city: p.city,
      requestStatus: latest.get(p.user_id) ?? null,
    });
  }
  return out;
}
