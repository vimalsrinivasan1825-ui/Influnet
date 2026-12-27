/**
 * What the opening card has already told someone, kept on the phone.
 *
 * Home shows the same list all the time, so the card is only worth raising when
 * something on it is new. No imports: unit tested from apps/web.
 */
export interface Waitlist {
  /** The newest proposal and request, and each project waiting on them at its stage. */
  lead: string[];
  /** Everything waiting that has a name, `lead` included. */
  all: string[];
  /** Unread messages. Null while the count has not loaded: say nothing about it. */
  messages: number | null;
}

export interface Seen {
  ids: string[];
  messages: number;
}

export const NOTHING_SEEN: Seen = { ids: [], messages: 0 };

/**
 * Home names only the newest two of each kind, so an older one can slide into
 * view when a newer one is dealt with. Only `lead` can be news.
 */
export function hasNews(seen: Seen, now: Waitlist): boolean {
  return now.lead.some((id) => !seen.ids.includes(id)) || (now.messages ?? 0) > seen.messages;
}

/** Remember this list. What was dealt with is forgotten, so its return is news again. */
export function sawAll(seen: Seen, now: Waitlist): Seen {
  return { ids: [...new Set([...now.lead, ...now.all])], messages: now.messages ?? seen.messages };
}

export function parseSeen(raw: string | null): Seen {
  try {
    const v = JSON.parse(raw ?? '') as Seen;
    if (Array.isArray(v.ids) && typeof v.messages === 'number') return v;
  } catch {
    // Never saved, or not ours.
  }
  return NOTHING_SEEN;
}
