/**
 * TCC: who is calling. A POST so phone numbers stay out of URLs and access logs;
 * it reads only.
 */

import { phoneKey } from '@influnet/core';
import { tccError, tccJson, withTccKey } from '@/lib/tcc/auth';
import { fetchFacts, withPlanDates } from '@/lib/tcc/query';
import { toCustomer } from '@/lib/tcc/serialize';

export async function POST(req: Request) {
  return withTccKey(req, async (db) => {
    const body = await req.json().catch(() => null);
    const phone = typeof body?.phone === 'string' ? body.phone : null;
    if (!phone || phone.length > 40) {
      return tccError(400, 'bad_request', 'Send a JSON body like { "phone": "+919876543210" }.');
    }

    const key = phoneKey(phone);
    const rows = key.length === 10 ? await withPlanDates(db, await fetchFacts(db, { phoneKey: key, limit: 50 })) : [];
    return tccJson({ data: rows.map(toCustomer) });
  });
}
