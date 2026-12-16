/** TCC: customers changed since a time, oldest change first, keyset paged. */

import { tccError, tccJson, withTccKey } from '@/lib/tcc/auth';
import { encodeCursor, fetchFacts, parseListParams } from '@/lib/tcc/query';
import { toCustomer } from '@/lib/tcc/serialize';

export async function GET(req: Request) {
  return withTccKey(req, async (db) => {
    const params = parseListParams(new URL(req.url).searchParams);
    if ('error' in params) return tccError(400, 'bad_request', params.error);

    // One extra row says whether another page exists.
    const rows = await fetchFacts(db, {
      updatedSince: params.updatedSince,
      cursor: params.cursor,
      limit: params.limit + 1,
    });
    const page = rows.slice(0, params.limit);
    const last = page[page.length - 1];
    const hasMore = rows.length > params.limit && !!last;

    return tccJson({
      data: page.map(toCustomer),
      next_cursor: hasMore ? encodeCursor({ u: last.updated_at, i: last.id }) : null,
      has_more: hasMore,
    });
  });
}
