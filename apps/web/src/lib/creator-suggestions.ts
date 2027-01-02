/** Creators who fit what a business can pay (migration 309). Service role only: `brandId` must be the signed-in user's own. */
import { topicsForBrand, type CreatorSuggestions, type PayRange } from '@influnet/core';
import { serviceRoleClient } from '@/lib/supabase/service';

function db() {
  const admin = serviceRoleClient();
  if (!admin) throw new Error('service role key missing');
  return admin as any;
}

export async function readSuggestions(brandId: string): Promise<CreatorSuggestions> {
  const [pay, brand] = await Promise.all([
    db().from('brand_budgets').select('pay_min, pay_max').eq('user_id', brandId).maybeSingle(),
    db().from('business_profiles').select('industry, preferred_creator_niches, approval_status').eq('user_id', brandId).maybeSingle(),
  ]);
  for (const r of [pay, brand]) if (r.error) throw r.error;
  const budget: PayRange | null = pay.data ? { min: pay.data.pay_min, max: pay.data.pay_max } : null;
  // A refused business cannot send a request, so there is nobody to suggest.
  if (!budget || brand.data?.approval_status === 'rejected') return { budget, creators: [] };

  const topics = topicsForBrand(brand.data?.industry, brand.data?.preferred_creator_niches);
  const { data: picks, error } = await db().rpc('suggest_creators', { p_brand: brandId, p_main: topics.main, p_near: topics.near });
  if (error) throw error;
  const ids = (picks ?? []).map((r: any) => r.creator_id);
  if (!ids.length) return { budget, creators: [] };
  const [people, pages] = await Promise.all([
    db().from('profiles').select('id, name').in('id', ids),
    db().from('influencer_profiles').select('user_id, username, avatar_url, instagram_followers').in('user_id', ids),
  ]);
  for (const r of [people, pages]) if (r.error) throw r.error;
  const name = new Map<string, string>(people.data.map((p: any) => [p.id, p.name?.trim()]));
  const page = new Map<string, any>(pages.data.map((p: any) => [p.user_id, p]));
  return {
    budget,
    creators: (picks as any[]).filter((r) => page.get(r.creator_id)?.username).map((r) => {
      const p = page.get(r.creator_id);
      return {
        user_id: r.creator_id, username: p.username, name: name.get(r.creator_id) || `@${p.username}`, avatar_url: p.avatar_url ?? null,
        price: Number(r.price), followers: p.instagram_followers ?? 0, topic: r.topic ?? null, same_place: !!r.same_place, over: r.tier === 2,
      };
    }),
  };
}

export async function saveBudget(brandId: string, pay: PayRange): Promise<void> {
  const { error } = await db().from('brand_budgets')
    .upsert({ user_id: brandId, pay_min: pay.min, pay_max: pay.max, updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
  if (error) throw error;
}

/** Only somebody they were shown: this is no way to ask who exists. */
export async function hideSuggestion(brandId: string, creatorId: string): Promise<void> {
  const { error } = await db().from('creator_suggestions').update({ hidden_at: new Date().toISOString() }).eq('brand_id', brandId).eq('creator_id', creatorId);
  if (error) throw error;
}
