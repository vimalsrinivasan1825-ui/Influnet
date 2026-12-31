/**
 * GET /api/admin/control?hours=1|24|168 → { hours, traffic, sessions, current, server }
 *
 * The owner's control room: requests, people signed in, every admin sign-in with
 * the pages it opened, and the server that answered. `current` is the sign-in
 * asking, so the page can mark it.
 */
import { adminJson, adminNoRoute, jsonError, sessionIdOf, withOwner } from '@/lib/api';

export async function GET(req: Request) {
  try {
    const auth = await withOwner(req);
    if (!auth.ok) return auth.res;
    const asked = Number(new URL(req.url).searchParams.get('hours'));
    const hours = [1, 24, 168].includes(asked) ? asked : 24;
    const [traffic, sessions] = await Promise.all([
      auth.supabase.rpc('owner_traffic', { p_hours: hours }),
      auth.supabase.rpc('owner_admin_sessions'),
    ]);
    const error = traffic.error ?? sessions.error;
    if (error) return jsonError(503, 'Could not read what is going on. Please try again.', error);
    return adminJson(req, {
      hours,
      traffic: traffic.data,
      sessions: sessions.data,
      current: sessionIdOf(req),
      server: {
        up_seconds: Math.round(process.uptime()),
        memory_mb: Math.round(process.memoryUsage().rss / 1_048_576),
      },
    });
  } catch (error) {
    return jsonError(500, 'Could not read what is going on', error);
  }
}

// Every method answers, as at an address that does not exist (lib/admin-owner.ts).
export { adminNoRoute as POST, adminNoRoute as PUT, adminNoRoute as PATCH, adminNoRoute as DELETE };
