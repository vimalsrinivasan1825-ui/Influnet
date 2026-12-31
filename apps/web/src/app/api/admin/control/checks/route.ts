/**
 * GET /api/admin/control/checks → { checked_at, services, sites, servers, builds }
 *
 * Really calls every outside service and says which answered. Owner only. Free,
 * read-only calls, and one answer is kept for a minute (lib/service-summary/live.ts).
 */
import { adminJson, jsonError, withOwner } from '@/lib/api';
import { liveChecks } from '@/lib/service-summary/live';

export const maxDuration = 60;

export async function GET(req: Request) {
  try {
    const auth = await withOwner(req);
    if (!auth.ok) return auth.res;
    return adminJson(req, await liveChecks(auth.supabase));
  } catch (error) {
    return jsonError(500, 'Could not check the services', error);
  }
}
