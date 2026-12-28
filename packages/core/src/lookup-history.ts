/**
 * Find creator's recent searches, for web and mobile. Kept on the device, one
 * list per account; the server never stores who a brand looked up. Only
 * creators who were found are kept.
 */
export interface LookupHistoryEntry {
  userId: string;
  username: string;
  name: string;
  avatarUrl?: string | null;
  verified?: boolean;
}

export const LOOKUP_HISTORY_MAX = 10;
export const lookupHistoryKey = (accountId: string) => `influnet:creator-lookups:${accountId}`;

/** Newest first, one row per creator. A missing picture never wipes a known one. */
export function addLookup(list: LookupHistoryEntry[], entry: LookupHistoryEntry): LookupHistoryEntry[] {
  const old = list.find((e) => e.userId === entry.userId);
  return [
    { ...entry, avatarUrl: entry.avatarUrl ?? old?.avatarUrl ?? null },
    ...list.filter((e) => e.userId !== entry.userId),
  ].slice(0, LOOKUP_HISTORY_MAX);
}

/** What was stored, or an empty list if it is missing or not ours. */
export function parseLookups(raw: string | null | undefined): LookupHistoryEntry[] {
  try {
    const v: unknown = JSON.parse(raw ?? '[]');
    if (!Array.isArray(v)) return [];
    return v
      .filter((e) => e && [e.userId, e.username, e.name].every((s) => typeof s === 'string' && s))
      .slice(0, LOOKUP_HISTORY_MAX);
  } catch {
    return [];
  }
}
