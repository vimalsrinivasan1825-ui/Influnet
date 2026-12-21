import { inboxTotal } from '@influnet/core';
import { useNotificationSummary } from './notification-summary';
import { useIsCreator } from './session';

/** The number on every bell: unread messages, requests to answer, new updates. */
export function useInboxCount(): number {
  const isCreator = useIsCreator();
  const s = useNotificationSummary((x) => x.summary);
  if (!s) return 0;
  return inboxTotal({
    // A server older than this app does not send the split.
    updates: s.unread_updates_count ?? s.unread_notifications_count,
    messages: s.unread_messages_count,
    pendingRequests: s.pending_requests_count,
    isCreator,
  });
}
