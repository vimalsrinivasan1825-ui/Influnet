/**
 * Page design reads and writes (migration 255). Every function there is service
 * role only, so the id passed in is trusted completely: every function but
 * `publicDesign` must only ever be given the signed-in user's own id.
 */
// Not lib/supabase/service: that one is 'no-store', which would stop Next from
// prerendering the signed-out profile page this feeds.
import { serviceRoleClient } from '@/lib/service-client';
import { captureException } from '@/lib/observability';

/** The design on a creator's public page, or null for today's page. A failure is today's page. */
export async function publicDesign(userId: string): Promise<string | null> {
  try {
    const admin = serviceRoleClient() as any;
    if (!admin) return null;
    const { data, error } = await admin.rpc('page_design_public', { p_user: userId });
    if (error) throw error;
    return typeof data === 'string' ? data : null;
  } catch (err) {
    captureException(err, { tags: { feature: 'page_designs', step: 'public' } });
    return null;
  }
}

export interface DesignState {
  enabled: boolean;
  instagram_verified: boolean;
  /** Everything in the setup list is filled in, which the topic designs ask for (migration 299). */
  profile_done: boolean;
  active: string | null;
  /** `niche`: the topic it is for. Only the creator's own topics are in the list. */
  designs: { key: string; stars: number | null; available: boolean; owned: boolean; niche: string | null }[];
  stars: { earned: number; used: number; left: number };
}

export async function designState(userId: string): Promise<DesignState | null> {
  const admin = serviceRoleClient() as any;
  if (!admin) return null;
  const { data, error } = await admin.rpc('page_design_state', { p_user: userId });
  if (error) throw error;
  return data as DesignState;
}

export type UseRefusal = 'off' | 'unavailable' | 'verify_instagram' | 'not_owned' | 'finish_profile' | 'not_your_topic';

/** Puts a design on the page. `null` goes back to today's page. */
export async function putDesignOnPage(userId: string, design: string | null): Promise<{ ok: true; active: string | null } | { ok: false; reason: UseRefusal }> {
  const admin = serviceRoleClient() as any;
  if (!admin) throw new Error('no service role');
  const { data, error } = await admin.rpc('page_design_use', { p_user: userId, p_design: design });
  if (error) throw error;
  return data;
}

export type GetAnswer =
  | { ok: true; paid: number; left: number }
  | { ok: false; reason: 'off' | 'unavailable' | 'verify_instagram' | 'price_changed' | 'not_enough'; stars?: number; left?: number };

/** Pays for a design with stars (migration 259). `stars` is the price they were shown. */
export async function getDesign(userId: string, design: string, stars: number): Promise<GetAnswer> {
  const admin = serviceRoleClient() as any;
  if (!admin) throw new Error('no service role');
  const { data, error } = await admin.rpc('page_design_get', { p_user: userId, p_design: design, p_stars: stars });
  if (error) throw error;
  return data;
}
