/**
 * A business invites a creator who is not here yet (migration 303). Service role only:
 * every id passed in must be the signed-in user's own.
 */
import { randomInt } from 'node:crypto';
import { INVITE_STARS, profileOrigin, type BrandInvite, type BrandInvites } from '@influnet/core';
import { businessCards } from '@/lib/business-cards';
import { logger } from '@/lib/logger';
import { notifyUser } from '@/lib/notify';
import { serviceRoleClient } from '@/lib/supabase/service';
import { hiddenFromViewer } from '@/lib/test-accounts';

const COLUMNS = 'id, code, handle, created_at, joined_at, creator_id';
interface Row { id: string; code: string; handle: string; created_at: string; joined_at: string | null; creator_id: string | null }

// No 0, 1, l or o: a code may be read out loud.
const LETTERS = 'abcdefghijkmnpqrstuvwxyz23456789';
export const INVITE_CODE = /^[a-z0-9]{10}$/;
const newCode = () => Array.from({ length: 10 }, () => LETTERS[randomInt(LETTERS.length)]).join('');

function db() {
  const admin = serviceRoleClient();
  if (!admin) throw new Error('service role key missing');
  return admin as any;
}

async function shape(brandId: string, rows: Row[], origin: string): Promise<BrandInvite[]> {
  const ids = rows.map((r) => r.creator_id).filter((v): v is string => !!v);
  const people = new Map<string, NonNullable<BrandInvite['creator']>>();
  if (ids.length) {
    const [hidden, names, slugs] = await Promise.all([
      hiddenFromViewer(brandId, ids),
      db().from('profiles').select('id, name').in('id', ids),
      db().from('influencer_profiles').select('user_id, username').in('user_id', ids),
    ]);
    if (names.error) throw names.error;
    if (slugs.error) throw slugs.error;
    const slug = new Map((slugs.data as { user_id: string; username: string | null }[]).map((s) => [s.user_id, s.username]));
    for (const p of names.data as { id: string; name: string }[]) {
      if (!hidden.has(p.id)) people.set(p.id, { user_id: p.id, name: p.name, username: slug.get(p.id) ?? null });
    }
  }
  return rows.map((r) => ({
    id: r.id, handle: r.handle, url: `${profileOrigin(origin)}/join/${r.code}`, created_at: r.created_at, joined_at: r.joined_at,
    creator: (r.creator_id && people.get(r.creator_id)) || null,
  }));
}

export async function listInvites(brandId: string, origin: string): Promise<BrandInvites> {
  const [list, joined] = await Promise.all([
    db().from('brand_invites').select(COLUMNS).eq('brand_id', brandId)
      .order('joined_at', { ascending: false, nullsFirst: false }).order('created_at', { ascending: false }).limit(50),
    db().from('brand_invites').select('id', { count: 'exact', head: true }).eq('brand_id', brandId).not('joined_at', 'is', null),
  ]);
  if (list.error) throw list.error;
  if (joined.error) throw joined.error;
  return { invites: await shape(brandId, list.data as Row[], origin), stars: (joined.count ?? 0) * INVITE_STARS };
}

export async function businessTurnedDown(brandId: string): Promise<boolean> {
  const { data, error } = await db().from('business_profiles').select('approval_status').eq('user_id', brandId).maybeSingle();
  if (error) throw error;
  return !data || data.approval_status === 'rejected';
}

/** The invite for this name. Inviting the same creator again answers the same link. */
export async function inviteCreator(brandId: string, handle: string, origin: string): Promise<BrandInvite> {
  const made = await db().from('brand_invites')
    .upsert({ brand_id: brandId, handle, code: newCode() }, { onConflict: 'brand_id,handle', ignoreDuplicates: true });
  if (made.error) throw made.error;
  const { data, error } = await db().from('brand_invites').select(COLUMNS).eq('brand_id', brandId).eq('handle', handle).single();
  if (error) throw error;
  return (await shape(brandId, [data as Row], origin))[0];
}

/** For the public page. Who invited, and nothing else about them. */
export async function inviteByCode(code: string): Promise<{ handle: string; brand: string; logo: string | null; checked: boolean; joined: boolean } | null> {
  if (!INVITE_CODE.test(code)) return null;
  const { data, error } = await db().from('brand_invites').select('handle, brand_id, joined_at').eq('code', code).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const [cards, biz] = await Promise.all([
    businessCards([data.brand_id]),
    db().from('business_profiles').select('approval_status').eq('user_id', data.brand_id).maybeSingle(),
  ]);
  // Turned down since, or gone: the link stops.
  if (biz.error) throw biz.error;
  if (!biz.data || biz.data.approval_status === 'rejected') return null;
  const card = cards.get(data.brand_id);
  return { handle: data.handle, brand: card?.companyName?.trim() || 'A business', logo: card?.logoUrl ?? null, checked: biz.data.approval_status === 'approved', joined: !!data.joined_at };
}

/**
 * The owner of `handle` just proved it. The database already joined the invites and gave
 * the stars; this tells both sides, once. Never throws: verifying must not fail for it.
 */
export async function tellInviteJoined(handle: string): Promise<void> {
  try {
    const { data, error } = await db().from('brand_invites').update({ told_at: new Date().toISOString() })
      .eq('handle', handle).not('joined_at', 'is', null).is('told_at', null).select('brand_id, creator_id');
    if (error) throw error;
    const rows = (data as { brand_id: string; creator_id: string | null }[]).filter((r) => r.creator_id);
    if (!rows.length) return;
    const creatorId = rows[0].creator_id!;
    const [cards, who] = await Promise.all([
      businessCards(rows.map((r) => r.brand_id)),
      db().from('profiles').select('name').eq('id', creatorId).maybeSingle(),
    ]);
    const name = (who.data?.name as string | undefined)?.trim() || `@${handle}`;
    for (const r of rows) {
      await notifyUser({
        userId: r.brand_id,
        type: 'announcement',
        title: `${name} joined Influnet`,
        body: `You invited @${handle}. Send your request now. You got ${INVITE_STARS} stars.`,
        link: `/dashboard/requests/new?to=${creatorId}&name=${encodeURIComponent(name)}`,
      });
    }
    const first = cards.get(rows[0].brand_id)?.companyName?.trim() || 'The brand that invited you';
    await notifyUser({
      userId: creatorId,
      type: 'announcement',
      title: 'Your Instagram is verified',
      body: rows.length === 1 ? `${first} invited you, and we told them you are here.` : `${first} and ${rows.length - 1} more invited you, and we told them you are here.`,
      link: '/dashboard/requests',
    });
  } catch (err) {
    logger.error('brand-invites: could not tell them', { error: String((err as { message?: string })?.message ?? err) });
  }
}
