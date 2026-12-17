/** TCC: one customer by id. A deleted account comes back as a stub (id and dates only). */

import { tccError, tccJson, withTccKey } from '@/lib/tcc/auth';
import { UUID, fetchDeleted, fetchFacts, withPlanDates } from '@/lib/tcc/query';
import { toCustomer, toDeletedStub } from '@/lib/tcc/serialize';

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return withTccKey(req, async (db) => {
    const { id } = await params;
    if (!UUID.test(id)) return tccError(404, 'not_found', 'Customer not found.');
    const [row] = await withPlanDates(db, await fetchFacts(db, { id, limit: 1 }));
    if (row) return tccJson(toCustomer(row));
    const [gone] = await fetchDeleted(db, { id, limit: 1 });
    if (gone) return tccJson(toDeletedStub(gone));
    return tccError(404, 'not_found', 'Customer not found.');
  });
}
