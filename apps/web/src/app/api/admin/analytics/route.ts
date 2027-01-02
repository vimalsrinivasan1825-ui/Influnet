import { adminJson, callerClient, jsonError, withAdmin } from '@/lib/api';

/**
 * Platform analytics, computed from our own database.
 *
 * Deliberately NOT PostHog. Two reasons: this works before anyone has created
 * a PostHog project (which is the state the product ships in), and it stays
 * correct for users running an ad blocker, which silently drops a meaningful
 * share of client-side analytics. PostHog answers "what did people click";
 * this answers "what is actually in the database", and for a marketplace the
 * second question is the one that matters.
 *
 * The RPCs guard themselves with is_admin(), so they must be called with the
 * CALLER's client — the service-role client has no auth.uid() and would fail
 * the check. Same trap documented on withAdmin in lib/api.ts.
 */

export async function GET(req: Request) {
  try {
    const auth = await withAdmin(req);
    if (!auth.ok) return auth.res;
    const { user } = auth;

    const url = new URL(req.url);
    const daysRaw = Number(url.searchParams.get('days') ?? 30);
    const days = Number.isFinite(daysRaw) ? Math.min(Math.max(Math.trunc(daysRaw), 1), 180) : 30;

    // Caller-scoped so is_admin() inside the RPCs sees a real auth.uid().
    const scoped = callerClient(req);

    const [growth, funnel, support, engagement, links] = await Promise.all([
      scoped.rpc('get_admin_growth_series', { p_days: days }),
      scoped.rpc('get_admin_funnel'),
      scoped.rpc('get_admin_support_stats'),
      // Migration 113. Answers the two-sided questions the single `signups`
      // number in the growth series cannot: how many of those were BUSINESSES,
      // and how many of them got as far as looking at a creator. Requested
      // separately (rather than folded into the growth series) so a database
      // that hasn't applied 113 yet degrades to `engagement: null` instead of
      // failing the whole analytics page.
      scoped.rpc('get_admin_engagement_stats', { p_days: days }),
      // Migration 307: of everybody who proved their Instagram, who has the link there now.
      (scoped.rpc as any)('admin_instagram_link_counts'),
    ]);

    // A missing RPC means migration 098 has not been applied yet. That is an
    // expected state on an environment that is behind, so it gets a specific
    // message rather than a generic 500 that sends someone reading logs.
    const missing = [growth.error, funnel.error, support.error].find((e) =>
      e?.message?.includes('does not exist')
    );
    if (missing) {
      return jsonError(
        503,
        'Analytics functions are not installed on this database yet. Apply migration 098 and retry.',
        missing
      );
    }

    if (growth.error) return jsonError(500, 'Could not load platform analytics', growth.error);

    return adminJson(req, {
      days,
      growth: growth.data ?? [],
      funnel: funnel.data ?? null,
      support: support.data ?? null,
      // null (not an error) when 113 hasn't been applied — see the call site.
      engagement: engagement.error ? null : (engagement.data ?? null),
      links: links.error ? null : (links.data ?? null),
      generated_at: new Date().toISOString(),
      generated_for: user.id,
    });
  } catch (error) {
    return jsonError(500, 'Could not load platform analytics', error);
  }
}
