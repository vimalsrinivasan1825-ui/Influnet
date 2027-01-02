import type { SupabaseClient } from '@supabase/supabase-js';
import { EXPO_RECEIPT_BATCH, getExpoReceipts } from './expo-push';
import { logger } from './logger';
import type { PushAttempt } from './push-outcome';

/**
 * What became of each instant phone alert (migration 305). Reminders and
 * broadcasts keep their own. Nothing here may stop an alert: it only writes down.
 */
interface Ticket { id: string; token: string }

/** `sent` is null when nothing could be tried, and empty when there is no phone to try. */
export async function noteAlertPush(sb: SupabaseClient, notificationId: string, userId: string, sent: PushAttempt[] | null): Promise<void> {
  try {
    const tickets: Ticket[] = (sent ?? []).flatMap((a) => (a.ticket.status === 'ok' && a.ticket.id ? [{ id: a.ticket.id, token: a.token }] : []));
    const failed = tickets.length ? null
      : !sent ? 'Phone alerts were switched off or not working.'
      : !sent.length ? 'They have no phone with notifications on.'
      : `Their phone did not take it (${sent[0].ticket.details?.error ?? 'no reason given'}).`;
    const { error } = await sb.from('alert_pushes').insert({
      notification_id: notificationId, user_id: userId, phones: tickets.length, tickets: tickets.length ? tickets : null, failed,
    });
    if (error) logger.warn('[alerts] could not save what became of an alert', { error: error.message });
  } catch (err) {
    logger.warn('[alerts] could not save what became of an alert', { error: String(err) });
  }
}

/** Ask Google and Apple, through Expo, about alerts sent 15 minutes to a day ago. Returns how many arrived. */
export async function readAlertReceipts(sb: SupabaseClient): Promise<number> {
  const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
  const { data, error } = await sb.from('alert_pushes').select('notification_id, tickets').not('tickets', 'is', null)
    .lt('sent_at', ago(15 * 60_000)).gt('sent_at', ago(86_400_000)).order('sent_at').limit(300);
  if (error) throw error;
  const rows = (data ?? []) as { notification_id: string; tickets: Ticket[] }[];
  const ids = rows.flatMap((r) => r.tickets.map((t) => t.id)).slice(0, EXPO_RECEIPT_BATCH);
  if (!ids.length) return 0;

  const receipts = await getExpoReceipts(ids);
  const now = new Date().toISOString();
  let arrived = 0;
  const gone = new Set<string>();
  await Promise.all(rows.map(async (r) => {
    const answers = r.tickets.flatMap((t) => (receipts[t.id] ? [{ ...receipts[t.id], token: t.token }] : []));
    for (const a of answers) if (a.details?.error === 'DeviceNotRegistered') gone.add(a.token);
    const ok = answers.some((a) => a.status === 'ok');
    if (!ok && answers.length < r.tickets.length) return; // not answered yet: ask again
    if (ok) arrived += 1;
    const { error: e } = await sb.from('alert_pushes').update({
      tickets: null,
      ...(ok ? { delivered_at: now } : { failed: `Their phone did not take it (${answers[0]?.details?.error ?? 'no reason given'}).` }),
    }).eq('notification_id', r.notification_id);
    if (e) throw e;
  }));
  // An app that was removed answers here. Left on, it is tried for ever.
  if (gone.size) {
    await sb.from('push_devices').update({ disabled_at: now, disabled_reason: 'DeviceNotRegistered' }).in('expo_token', [...gone]);
  }
  return arrived;
}
