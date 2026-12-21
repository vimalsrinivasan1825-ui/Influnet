import { inboxTotal } from '@influnet/core';
import { useNotificationSummary } from './notification-summary';
import { useIsCreator } from './session';

/** The number on every bell: requests to answer and new updates. Unread chats are on the Messages tab. */
export function useInboxCount(): number {
  const isCreator = useIsCreator();
  const s = useNotificationSummary((x) => x.summary);
  if (!s) return 0;
  return inboxTotal({
    // A server older than this app does not send the split.
    updates: s.unread_updates_count ?? s.unread_notifications_count,
    messages: 0,
    pendingRequests: s.pending_requests_count,
    isCreator,
  });
}
