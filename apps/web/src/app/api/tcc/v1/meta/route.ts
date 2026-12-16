/** TCC: what this app is, its onboarding stages and how many customers it has. */

import { tccJson, withTccKey } from '@/lib/tcc/auth';
import { countCustomers } from '@/lib/tcc/query';
import { CUSTOMER_TYPES, ONBOARDING_STAGES, USAGE_LABELS } from '@/lib/tcc/serialize';

export async function GET(req: Request) {
  return withTccKey(req, async (db) =>
    tccJson({
      app: 'influnet',
      app_name: 'Influnet',
      api_version: '1.0',
      server_time: new Date().toISOString(),
      customer_types: CUSTOMER_TYPES,
      onboarding_stages: ONBOARDING_STAGES,
      usage_labels: USAGE_LABELS,
      total_customers: await countCustomers(db),
    }),
  );
}
