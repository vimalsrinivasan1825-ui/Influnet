/** One instant alert and what became of it (migration 305), as the console shows it. Safe for the browser. */
export interface AlertPush {
  notification_id: string;
  sent_at: string;
  phones: number;
  delivered_at: string | null;
  failed: string | null;
}

/** For the person's page in the console. */
export function alertPushText(p: AlertPush | undefined): string {
  if (!p) return 'phone: not recorded';
  if (p.delivered_at) return 'phone: accepted by Apple or Google';
  if (p.failed) return `phone: not sent. ${p.failed}`;
  return Date.now() - Date.parse(p.sent_at) > 86_400_000 ? 'phone: sent, never confirmed' : 'phone: sent, waiting for an answer';
}
