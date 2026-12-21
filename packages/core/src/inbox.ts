/**
 * The inbox behind the bell, the same on web and mobile.
 *
 * Primary is what another person did or is waiting for: messages, requests and
 * the steps of a deal. Secondary is everything the platform itself says:
 * profile views, reminders, news, plan notes.
 */
export type InboxBucket = 'primary' | 'secondary';

const PRIMARY = new Set([
  'message', 'collab_request', 'collab_accepted', 'collab_declined', 'project_stage', 'project_cancel',
]);

/** An unknown type is Secondary: a new kind of notice must not crowd out people. */
export function inboxBucket(type: string | null | undefined): InboxBucket {
  return type && PRIMARY.has(type) ? 'primary' : 'secondary';
}

/**
 * Types already counted by their own row (unread chats, open requests), so the
 * bell must not count their notifications a second time.
 */
export const COUNTED_ELSEWHERE = ['message', 'collab_request'] as const;

export function countsAsUpdate(type: string | null | undefined): boolean {
  return !(COUNTED_ELSEWHERE as readonly string[]).includes(type ?? '');
}

/**
 * The number on the bell. A brand's sent requests wait on the creator, not on
 * the brand, so they never count for a brand.
 */
export function inboxTotal(c: {
  updates: number;
  messages: number;
  pendingRequests: number;
  isCreator: boolean;
}): number {
  return c.updates + c.messages + (c.isCreator ? c.pendingRequests : 0);
}
