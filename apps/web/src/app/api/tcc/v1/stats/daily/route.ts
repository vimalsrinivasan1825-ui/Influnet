/**
 * TCC: counts per India day — sign-ups, deletions, active users, Pro bought,
 * lapsed and renewed, money collected. Numbers only, no personal data.
 */

import { tccError, tccJson, withTccKey } from '@/lib/tcc/auth';
import { fetchDailyStats, parseStatsParams } from '@/lib/tcc/query';

export async function GET(req: Request) {
  return withTccKey(req, async (db) => {
    const params = parseStatsParams(new URL(req.url).searchParams);
    if ('error' in params) return tccError(400, 'bad_request', params.error);

    const rows = await fetchDailyStats(db, params.from, params.to);
    return tccJson({
      app: 'influnet',
      timezone: 'Asia/Kolkata',
      currency: 'INR',
      days: rows.map((r) => ({
        date: r.day,
        signups: r.signups,
        deletions: r.deletions,
        active_users: r.active_users,
        premium_started: r.premium_started,
        premium_cancelled: r.premium_cancelled,
        renewals: r.renewals,
        // Pro passes paid that day, in rupees. Refunds are not recorded in pro_orders, so none are taken off.
        revenue: Number(r.revenue_paise) / 100,
      })),
    });
  });
}
