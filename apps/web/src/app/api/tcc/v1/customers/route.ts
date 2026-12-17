/** TCC: customers changed since a time, oldest change first, keyset paged. */

import { tccError, tccJson, withTccKey } from '@/lib/tcc/auth';
import { encodeCursor, fetchDeleted, fetchFacts, mergeByStamp, parseListParams, withPlanDates } from '@/lib/tcc/query';
import { isDeleted, toCustomer, toDeletedStub } from '@/lib/tcc/serialize';

export async function GET(req: Request) {
  return withTccKey(req, async (db) => {
    const params = parseListParams(new URL(req.url).searchParams);
    if ('error' in params) return tccError(400, 'bad_request', params.error);

    // One extra row says whether another page exists. Live customers and
    // deleted stubs share one (updated_at, id) order and one cursor, so each
    // side is read to the same depth and merged.
    const page = { updatedSince: params.updatedSince, cursor: params.cursor, limit: params.limit + 1 };
    const [live, gone] = await Promise.all([
      fetchFacts(db, page),
      params.includeDeleted ? fetchDeleted(db, page) : Promise.resolve([]),
    ]);
    const rows = mergeByStamp(live, gone);
    const kept = rows.slice(0, params.limit);
    const last = kept[kept.length - 1];
    const hasMore = rows.length > params.limit && !!last;

    const customers = await withPlanDates(db, kept.filter((r) => !isDeleted(r)) as Awaited<ReturnType<typeof fetchFacts>>);
    const byId = new Map(customers.map((c) => [c.id, c]));

    return tccJson({
      data: kept.map((r) => (isDeleted(r) ? toDeletedStub(r) : toCustomer(byId.get(r.id)!))),
      next_cursor: hasMore ? encodeCursor({ u: last.updated_at, i: last.id }) : null,
      has_more: hasMore,
    });
  });
}
