/** Which creator brought a business here (migration 306). Service role only: `brandId` must be the signed-in user's own. */
import type { BrandSource, BrandSourceKey, BrandSourceVia } from '@influnet/core';
import { lockedAmong } from '@/lib/creator-setup';
import { serviceRoleClient } from '@/lib/supabase/service';
import { hiddenFromViewer } from '@/lib/test-accounts';

function db() {
  const admin = serviceRoleClient();
  if (!admin) throw new Error('service role key missing');
  return admin as any;
}

/** Somebody holds exactly this name but brands may not ask them yet. Never says so of a test account. */
export async function notReadyYet(viewerId: string, ids: string[]): Promise<boolean> {
  if (!ids.length) return false;
  const [hidden, locked] = await Promise.all([hiddenFromViewer(viewerId, ids), lockedAmong(ids)]);
  return ids.some((id) => locked.has(id) && !hidden.has(id));
}

/** Of these creators, the first this business may see. */
export async function firstVisible(brandId: string, ids: string[]): Promise<string | null> {
  if (!ids.length) return null;
  const [hidden, locked] = await Promise.all([hiddenFromViewer(brandId, ids), lockedAmong(ids)]);
  return ids.find((id) => !hidden.has(id) && !locked.has(id)) ?? null;
}

/** Their latest request, one still open or said yes to first. */
async function latestRequest(brandId: string): Promise<BrandSource['request']> {
  const { data, error } = await db().from('collab_requests').select('status, to_user_id').eq('from_user_id', brandId)
    .order('created_at', { ascending: false }).limit(20);
  if (error) throw error;
  const one = (data ?? []).find((r: any) => r.status === 'accepted') ?? (data ?? []).find((r: any) => r.status === 'pending' || r.status === 'on_hold') ?? data?.[0];
  if (!one) return null;
  const { data: who } = await db().from('profiles').select('name').eq('id', one.to_user_id).maybeSingle();
  return { to: who?.name?.trim() || 'the creator', status: one.status };
}

export async function readBrandSource(brandId: string): Promise<BrandSource> {
  const [{ data, error }, request] = await Promise.all([
    db().from('brand_sources').select('source, creator_id').eq('user_id', brandId).maybeSingle(),
    latestRequest(brandId),
  ]);
  if (error) throw error;
  const source = (data?.source ?? null) as BrandSourceKey | null;
  const id = data?.creator_id ? await firstVisible(brandId, [data.creator_id]) : null;
  if (!id) return { source, creator: null, sent: false, request };
  const [who, page, asked] = await Promise.all([
    db().from('profiles').select('name').eq('id', id).maybeSingle(),
    db().from('influencer_profiles').select('username, avatar_url').eq('user_id', id).maybeSingle(),
    db().from('collab_requests').select('id').eq('from_user_id', brandId).eq('to_user_id', id).limit(1),
  ]);
  for (const r of [who, page, asked]) if (r.error) throw r.error;
  if (!who.data || !page.data?.username) return { source, creator: null, sent: false, request };
  return {
    source,
    creator: { user_id: id, username: page.data.username, name: who.data.name?.trim() || `@${page.data.username}`, avatar_url: page.data.avatar_url ?? null },
    sent: asked.data.length > 0,
    request,
  };
}

export async function saveBrandSource(brandId: string, source: BrandSourceKey, via: BrandSourceVia, creatorId: string | null): Promise<void> {
  const { error } = await db().from('brand_sources')
    .upsert({ user_id: brandId, source, via, creator_id: creatorId, updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
  if (error) throw error;
}

/** Null when it cannot be read: the visitor then gets the ordinary signup. */
export async function creatorUsername(id: string): Promise<string | null> {
  try {
    const { data } = await db().from('influencer_profiles').select('username').eq('user_id', id).maybeSingle();
    return data?.username ?? null;
  } catch {
    return null;
  }
}
