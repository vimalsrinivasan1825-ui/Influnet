/**
 * A short-lived copy of the heavy admin reads, held in the server's memory, so
 * three browsers with the console open cost one database read, not three.
 *
 * It holds the UNMASKED rows: call it only after withAdmin, and keep sending
 * the result through adminJson, which hides fields per caller. Any admin write
 * empties it. Each replica has its own copy, so a change made elsewhere (a new
 * signup, or a write on another replica) shows up within the lifetime below.
 */
const LIFETIME_MS = 30_000;

const store = new Map<string, { at: number; value: Promise<unknown> }>();

export function cached<T>(key: string, load: () => Promise<T>, now = Date.now()): Promise<T> {
  // Tests mock the database per case; a copy from the last case would leak in.
  if (process.env.NODE_ENV === 'test') return load();
  const hit = store.get(key);
  if (hit && now - hit.at < LIFETIME_MS) return hit.value as Promise<T>;
  const value = load();
  store.set(key, { at: now, value });
  // A failed read is never kept.
  value.catch(() => {
    if (store.get(key)?.value === value) store.delete(key);
  });
  return value;
}

export function bustAdminCache() {
  store.clear();
}
