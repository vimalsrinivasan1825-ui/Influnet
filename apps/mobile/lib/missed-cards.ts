/**
 * Which notifications deserve an in-app card they never got.
 *
 * A card is drawn when the live event arrives, so anything written while the app
 * was closed, asleep or reconnecting had none. On opening, the unread rows since
 * the last card are shown instead. No imports, so the unit tests can load it.
 */
export interface NotificationRow {
  id: string | number;
  type?: string | null;
  title?: string | null;
  body?: string | null;
  link?: string | null;
  read_at?: string | null;
  created_at: string;
}

/** Older than this is history, not news: it stays in the list behind the bell. */
const FRESH_MS = 24 * 60 * 60_000;
const MOST = 3;

/** Newest first, three at most. `after` is when the last card shown was written. */
export function missedCards(rows: NotificationRow[], after: string | null, now = Date.now()): NotificationRow[] {
  const from = Math.max(now - FRESH_MS, after ? Date.parse(after) || 0 : 0);
  return rows
    .filter((r) => r.type !== 'message' && !r.read_at && Date.parse(r.created_at) > from)
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
    .slice(0, MOST);
}
