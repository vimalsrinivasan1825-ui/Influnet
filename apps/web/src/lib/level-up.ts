import type { BadgeKey, LevelUp, PublicLevelUp } from '@influnet/core';
// Not lib/supabase/service: that one is 'no-store', which would stop Next from
// prerendering the signed-out profile page this feeds.
import { serviceRoleClient } from '@/lib/service-client';
import { captureException } from '@/lib/observability';

/**
 * Level Up reads (migration 216). Every function in that migration is service
 * role only, so the id passed in here is trusted completely: `refreshLevelUp`
 * must only ever be given the signed-in user's own id.
 *
 * Level Up decorates other screens. A failure here is reported and then treated
 * as "switched off", so it can never take a profile or an applicant list down.
 */

/** Pays any star now due and returns the creator's own summary. Null = off, or not a creator. */
export async function refreshLevelUp(userId: string, opened = false): Promise<LevelUp | null> {
  const admin = serviceRoleClient() as any;
  if (!admin) return null;
  const { data, error } = await admin.rpc('level_up_refresh', { p_user: userId, p_opened: opened });
  if (error) {
    captureException(error, { tags: { feature: 'level_up', step: 'refresh' } });
    return null;
  }
  return (data as LevelUp | null) ?? null;
}

/** What brands see, for many creators in one read. Missing from the map = nothing to show. */
export async function creatorsLevelUp(userIds: (string | null | undefined)[]): Promise<Map<string, PublicLevelUp>> {
  const out = new Map<string, PublicLevelUp>();
  const ids = [...new Set(userIds.filter((v): v is string => !!v))];
  const admin = serviceRoleClient() as any;
  if (!admin || ids.length === 0) return out;
  try {
    for (let i = 0; i < ids.length; i += 200) {
      const { data, error } = await admin.rpc('get_creators_level_up', { p_users: ids.slice(i, i + 200) });
      if (error) throw error;
      for (const r of (data ?? []) as (PublicLevelUp & { user_id: string })[]) {
        out.set(r.user_id, {
          level: r.level ?? null,
          badges: (r.badges ?? []) as BadgeKey[],
          rating: r.rating == null ? null : Number(r.rating),
          rating_count: r.rating_count ?? 0,
          reply_minutes: r.reply_minutes ?? null,
        });
      }
    }
  } catch (err) {
    captureException(err, { tags: { feature: 'level_up', step: 'public' } });
  }
  return out;
}

export async function creatorLevelUp(userId: string): Promise<PublicLevelUp | null> {
  return (await creatorsLevelUp([userId])).get(userId) ?? null;
}
