/**
 * The photo or logo of someone you deal with, by user id.
 *
 * The lists that show people carry a name and no picture. Their profile route
 * has it, but every read of that route counts as a profile view, so an inbox
 * would inflate everybody's numbers. These two reads count nothing: a creator's
 * photo is an open column, and a brand's logo comes from the same function its
 * page uses, which answers only for a brand you have dealings with.
 */
import { useEffect } from 'react';
import { create } from 'zustand';
import { useSession } from './session';
import { supabase } from './supabase';

const FRESH_MS = 10 * 60_000;
/** Brands are asked for one by one; this many at a time. */
const AT_ONCE = 6;

export interface Person {
  id?: string | null;
  role?: string | null;
  username?: string | null;
}

const usePhotos = create<{ photos: Record<string, string | null> }>(() => ({ photos: {} }));

let owner: string | null = null;
const askedAt = new Map<string, number>();
let queue = new Map<string, Person>();
let timer: ReturnType<typeof setTimeout> | null = null;

async function flush() {
  timer = null;
  const viewer = owner;
  const people = [...queue.values()];
  queue = new Map();
  if (!viewer) return;

  const keep = (found: Record<string, string | null>) => {
    if (owner === viewer) usePhotos.setState((s) => ({ photos: { ...s.photos, ...found } }));
  };
  // A read that failed may be tried again by the next screen.
  const failed = (id: string) => askedAt.delete(id);

  const creators = people.filter((p) => p.role === 'influencer').map((p) => p.id!);
  const brands = people.filter((p) => p.role === 'business_owner' && p.username);

  const readCreators = async () => {
    if (!creators.length) return;
    try {
      const { data, error } = await supabase.from('influencer_profiles').select('user_id, avatar_url').in('user_id', creators);
      if (error) throw error;
      keep(Object.fromEntries((data as { user_id: string; avatar_url: string | null }[]).map((r) => [r.user_id, r.avatar_url])));
    } catch {
      creators.forEach(failed);
    }
  };
  const readBrands = async () => {
    for (let i = 0; i < brands.length; i += AT_ONCE) {
      await Promise.all(brands.slice(i, i + AT_ONCE).map(async (p) => {
        try {
          const { data, error } = await supabase.rpc('get_business_eligibility', { p_slug: p.username, p_viewer_user_id: viewer });
          if (error) throw error;
          keep({ [p.id!]: (data as { avatarUrl?: string | null } | null)?.avatarUrl ?? null });
        } catch {
          failed(p.id!);
        }
      }));
    }
  };
  await Promise.all([readCreators(), readBrands()]);
}

/** Their picture, or null while unknown and when they have none. */
export function usePersonPhoto({ id, role, username }: Person): string | null {
  const me = useSession((s) => s.session?.user.id ?? s.profile?.id ?? null);
  const photo = usePhotos((s) => (id ? s.photos[id] : null));

  useEffect(() => {
    if (owner !== me) {
      owner = me;
      askedAt.clear();
      queue.clear();
      usePhotos.setState({ photos: {} });
    }
    if (!me || !id || (role !== 'influencer' && !(role === 'business_owner' && username))) return;
    if (Date.now() - (askedAt.get(id) ?? 0) < FRESH_MS) return;
    askedAt.set(id, Date.now());
    queue.set(id, { id, role, username });
    timer ??= setTimeout(() => void flush(), 30);
  }, [me, id, role, username]);

  return photo ?? null;
}
