/** TCC: one customer by id. A deleted account is 404: nothing of it is kept. */

import { tccError, tccJson, withTccKey } from '@/lib/tcc/auth';
import { UUID, fetchFacts } from '@/lib/tcc/query';
import { toCustomer } from '@/lib/tcc/serialize';

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return withTccKey(req, async (db) => {
    const { id } = await params;
    const [row] = UUID.test(id) ? await fetchFacts(db, { id, limit: 1 }) : [];
    if (!row) return tccError(404, 'not_found', 'Customer not found.');
    return tccJson(toCustomer(row));
  });
}
