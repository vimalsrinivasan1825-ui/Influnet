import { getExpoReceipts, type ExpoReceipt, type ExpoTicket } from './expo-push';
import { serviceRoleClient } from './service-client';

/** One phone a notification was sent to, and what Expo said about it. */
export interface PushAttempt {
  token: string;
  ticket: ExpoTicket;
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * What really happened to a push someone sent by hand, in one sentence for the
 * admin. `null` means it could not be tried at all (switched off, or Expo down).
 *
 * "Sent" is not the same as "arrived": Expo takes the message, and only the
 * receipt a moment later says whether Google or Apple did.
 */
export async function pushOutcome(sent: PushAttempt[] | null, pauseMs = 2500): Promise<string> {
  if (!sent) return 'It is in their app, but the phone notification could not be sent just now.';
  if (!sent.length) return 'It is in their app. They have no phone with notifications turned on.';

  const accepted = sent.filter((s) => s.ticket.status === 'ok' && s.ticket.id);
  let receipts: Record<string, ExpoReceipt> = {};
  for (let i = 0; i < 3 && accepted.length && Object.keys(receipts).length < accepted.length; i++) {
    await wait(pauseMs);
    receipts = await getExpoReceipts(accepted.map((s) => s.ticket.id!)).catch(() => receipts);
  }

  const results = sent.map((s) => ({ token: s.token, result: s.ticket.status === 'error' ? s.ticket : receipts[s.ticket.id ?? ''] }));
  // An old install answers here, not on the ticket. Left on, it is tried forever.
  const gone = results.filter((r) => r.result?.details?.error === 'DeviceNotRegistered').map((r) => r.token);
  if (gone.length) {
    await serviceRoleClient()?.from('push_devices')
      .update({ disabled_at: new Date().toISOString(), disabled_reason: 'DeviceNotRegistered' } as never).in('expo_token', gone);
  }

  const reached = results.filter((r) => r.result?.status === 'ok').length;
  if (reached) return `Google or Apple accepted it for ${reached === 1 ? 'their phone' : `${reached} of their phones`}.`;
  const errors = results.map((r) => r.result).filter((r) => r?.status === 'error');
  if (errors.length < results.length) return 'Sent. Their phone has not confirmed it yet.';
  const code = errors.find((e) => e?.details?.error !== 'DeviceNotRegistered')?.details?.error;
  if (!code) return 'It is in their app. They no longer have the app on a phone with notifications on.';
  return code === 'InvalidCredentials'
    ? 'It is in their app, but the phone notification failed: the push key for this app is missing.'
    : `It is in their app, but the phone notification failed (${code}).`;
}
