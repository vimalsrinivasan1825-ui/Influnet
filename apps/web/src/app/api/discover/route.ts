import { notReadyYet } from '@/lib/brand-source';
import { lockedAmong } from '@/lib/creator-setup';
import { NextResponse } from 'next/server';
import { withAuth, jsonError } from '@/lib/api';
import { hiddenFromViewer } from '@/lib/test-accounts';
import { enforceRateLimit } from '@/lib/rate-limit';
import { resolveLookup } from '@/lib/search-query';
import { findCreatorIds, type LookupMatch } from '@/lib/creator-lookup';
import { serviceRoleClient } from '@/lib/supabase/service';
import { z } from 'zod';
import { captureServer } from '@/lib/analytics-server';

const QuerySchema = z.object({
  q: z.string().max(100).optional(),
  niche: z.string().max(50).optional(),
  industry: z.string().max(50).optional(),
  location: z.string().max(100).optional(),
  cursor: z.string().uuid().optional(),
  id: z.string().uuid().optional(),
});

/**
 * Creator LOOKUP. Not a search, as of 2026-09-30.
 *
 * ── What changed and why ─────────────────────────────────────────────────
 * This route spent most of its life as a real search: the RPC matched name,
 * headline, bio and niche tags, so typing "food" returned a roster of food
 * creators. That roster is now switched off deliberately — a brand reaches a
 * creator it already knows, by Influnet username, by the Instagram name that
 * creator has proven, or by a pasted link to either, and the platform does not offer a directory of people to browse through.
 *
 * Two things follow from that, and both are load-bearing:
 *
 *   • A query that does not name anybody returns `{ results: [] }`,
 *     not an error and not a near-miss. No suggestions, no "did you mean" —
 *     those are the browse behaviour wearing a different hat.
 *   • The niche / industry / location filters are accepted and IGNORED rather
 *     than rejected. Older mobile builds still send them; 400-ing those
 *     installs would break a screen that otherwise degrades to a lookup
 *     cleanly. They are parsed only so an old client cannot 400 itself.
 *
 * The `search.browse` plan gate that used to guard filter-only queries is gone
 * with the feature it guarded. The `search.browse` key stays in @influnet/core
 * because nothing else about the plan vocabulary changed and removing a key
 * from a shipped mobile bundle's expectations buys nothing.
 *
 * `findCreatorIds` decides who matches, exactly; the RPC (migration 145) then
 * loads each one by id, so it still applies its own rules on who is visible.
 * A bare word can be one person's username and another's Instagram name, so
 * there are at most two results, username first, each with `matched_by`.
 */
export async function GET(req: Request) {
  try {
    const auth = await withAuth(req);
    if (!auth.ok) return auth.res;
    const { supabase, role, user } = auth;

    // Still rate limited: a lookup is cheap per call, but an unthrottled exact
    // lookup is a username enumerator.
    const limited = await enforceRateLimit(req, {
      bucket: 'discover:search', limit: 30, windowMs: 60_000, key: user.id,
    });
    if (limited) return limited;

    const url = new URL(req.url);
    const parsed = QuerySchema.safeParse({
      q: url.searchParams.get('q') || undefined,
      niche: url.searchParams.get('niche') || undefined,
      industry: url.searchParams.get('industry') || undefined,
      location: url.searchParams.get('location') || undefined,
      cursor: url.searchParams.get('cursor') || undefined,
      id: url.searchParams.get('id') || undefined,
    });
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid query parameters' }, { status: 400 });
    }
    const { q, id } = parsed.data;

    // `id` is a different question — "give me this one creator, by uuid" — and
    // is how /dashboard/requests/new renders the person a request is being
    // addressed to. It never took a query and is untouched by the above.
    const want = !id && q ? resolveLookup(q) : null;

    if (!id && !want) {
      // Nothing to look up: free text, a half-typed word, or filters alone.
      return NextResponse.json({ userRole: role, results: [], nextCursor: null });
    }

    let matches: LookupMatch[] = [];
    if (want) {
      const admin = serviceRoleClient();
      if (!admin) return jsonError(500, 'Failed to fetch creators', new Error('service role key missing'));
      matches = await findCreatorIds(admin, want);
    }

    const loaded = await Promise.all(
      (id ? [id] : matches.map((m) => m.userId)).map((one) =>
        supabase.rpc('search_influencers', {
          p_q: null, p_niche: null, p_location: null, p_cursor: null, p_limit: 1, p_id: one,
        }),
      ),
    );
    const failed = loaded.find((r) => r.error);
    if (failed) return jsonError(500, 'Failed to fetch creators', failed.error);
    const matched = loaded.flatMap((r, i) =>
      ((r.data as any[]) || []).map((row) => (id ? row : { ...row, matched_by: matches[i].matchedBy })),
    );
    // Test accounts (migration 212) never appear to a real user.
    const hidden = await hiddenFromViewer(user.id, matched.map((r) => r.user_id ?? r.id));
    // Nor does a creator who has not verified their Instagram yet (migration 245).
    for (const one of await lockedAmong(matched.map((r) => r.user_id ?? r.id))) hidden.add(one);
    const results = matched.filter((r) => !hidden.has(r.user_id ?? r.id));

    /**
     * Match analytics (migration 160). The typed query is NEVER stored — it
     * always names a person, which makes it more identifying than before, not
     * less. Fire-and-forget: a logging failure must not fail a lookup.
     */
    void (supabase.rpc as any)('log_search_event', {
      p_surface: 'discover',
      p_has_query: Boolean(want),
      p_query_length: (q ?? '').length,
      p_niche: null,
      p_industry: null,
      p_location: null,
      p_result_count: results.length,
    }).then(() => {}, () => {});

    // Same rule as log_search_event above: never the query, only its shape.
    captureServer('discover_searched', user.id, { has_query: Boolean(want), found: results.length > 0 }, req);

    // The username is right, but they have not verified Instagram yet. Without this the
    // brand reads "no creator found" and checks a spelling that was correct.
    const notReady = role === 'business_owner' && !results.length && (await notReadyYet(user.id, matches.map((m) => m.userId)));

    return NextResponse.json({
      userRole: role,
      results,
      // Nobody here by that name: a business may invite them.
      invite: role === 'business_owner' && !results.length && !notReady && want?.instagram ? { handle: want.instagram } : null,
      not_ready: notReady,
      // An exact lookup returns at most two rows, so there is never a next page.
      nextCursor: null,
    });
  } catch (error: any) {
    return jsonError(500, 'Internal server error', error);
  }
}
