// Counts the paid Instagram reads people cause, so the link checks (migration
// 253) can keep that much credit back for them. Writes nothing while the mode is
// off, is never waited for, and never throws.

import { serviceRoleClient } from './service-client';

export function countPaidLookup(): void {
  try {
    const db = serviceRoleClient();
    if (!db) return;
    void Promise.resolve(db.rpc('instagram_link_count', { p_lookups: 1 })).catch(() => {});
  } catch {
    // Counting must never cost anybody their lookup.
  }
}
