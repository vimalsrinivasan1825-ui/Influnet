/** The daily service summary with this server's keys and records. */
import type { SupabaseClient } from '@supabase/supabase-js';
import { flagFresh, vendorEnabled } from '@/lib/feature-flags';
import { logger } from '@/lib/logger';
import { getStreamClient } from '@/lib/stream';
import { readServices, type Context, type Plan, type Row } from './readers';

export { summaryCard, needsAttention, overall } from './card';
export { emailSummary, summaryRecipients } from './email';
export type { Row } from './readers';

/** The same statuses the email limiter counts as gone out. */
const SENT = ['sent', 'delivered', 'bounced', 'complained'];

export async function serviceContext(admin: SupabaseClient, now = new Date()): Promise<Context> {
  const counted = async (table: string, since: Date, statuses?: string[]) => {
    let q = admin.from(table).select('id', { count: 'exact', head: true }).gte('created_at', since.toISOString());
    if (statuses) q = q.in('status', statuses);
    const { count, error } = await q;
    return error || count === null ? null : count;
  };
  const plans = await admin.from('service_plans').select('key, price, currency, cycle, renews_on, monthly_limit, daily_limit, low_mark, storage_limit_mb');
  // Without them the card still goes out; it just shows no prices or limits.
  if (plans.error) logger.warn('[services] the plans could not be read', { error: plans.error.message });
  // Loads the vendor switches before they are asked about.
  await flagFresh('notify_emails');
  return {
    now,
    env: process.env,
    fetch,
    plans: new Map(((plans.data ?? []) as Plan[]).map((p) => [p.key, { ...p, price: p.price === null ? null : Number(p.price) }])),
    emailsSince: (since) => counted('email_deliveries', since, SENT),
    smsSince: (since) => counted('phone_otp_sessions', since),
    vendorOn: vendorEnabled,
    database: async () => {
      const { data, error } = await admin.rpc('database_health');
      if (error) logger.warn('[services] the database size could not be read', { error: error.message });
      return error ? null : data;
    },
    chat: () => getStreamClient().getAppSettings(),
  };
}

export async function serviceRows(admin: SupabaseClient, now = new Date(), extraEmails = 0): Promise<Row[]> {
  return readServices({ ...(await serviceContext(admin, now)), extraEmails });
}

/** What earlier tries today already got out, so a retry does not send it again. */
export async function sentToday(admin: SupabaseClient, now = new Date()): Promise<{ teams: boolean; emails: number }> {
  const day = new Date(now.getTime() + 5.5 * 3600_000).toISOString().slice(0, 10);
  const { data, error } = await admin.from('job_runs').select('counts').eq('job', 'services').eq('mode', 'on').eq('day', day);
  if (error) logger.warn('[services] earlier runs could not be read', { error: error.message });
  const counts = ((data ?? []) as { counts: { teams_posted?: number; emails_sent?: number } | null }[]).map((r) => r.counts);
  return {
    teams: counts.some((c) => c?.teams_posted === 1),
    emails: Math.max(0, ...counts.map((c) => c?.emails_sent ?? 0)),
  };
}
