/** TCC: what this app is, what this API serves, its onboarding stages and how many customers it has. */

import { tccJson, withTccKey } from '@/lib/tcc/auth';
import { countCustomers, fetchStatsSince } from '@/lib/tcc/query';
import { CUSTOMER_TYPES, ENDPOINTS, ONBOARDING_STAGES, SUPPORTED_FIELDS, USAGE_LABELS } from '@/lib/tcc/serialize';

export async function GET(req: Request) {
  return withTccKey(req, async (db) => {
    const [total, since] = await Promise.all([countCustomers(db), fetchStatsSince(db)]);
    return tccJson({
      app: 'influnet',
      app_name: 'Influnet',
      api_version: '1.1',
      server_time: new Date().toISOString(),
      endpoints: ENDPOINTS,
      fields: SUPPORTED_FIELDS,
      stats_since: since,
      customer_types: CUSTOMER_TYPES,
      onboarding_stages: ONBOARDING_STAGES,
      usage_labels: USAGE_LABELS,
      total_customers: total,
    });
  });
}
