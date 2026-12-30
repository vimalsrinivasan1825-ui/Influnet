/**
 * Page design reads and writes (migration 255). Every function there is service
 * role only, so the id passed in is trusted completely: `designState` and
 * `useDesign` must only ever be given the signed-in user's own id.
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
