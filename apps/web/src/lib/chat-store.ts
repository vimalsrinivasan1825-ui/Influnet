/**
 * The chats this browser has seen, kept on the device so Messages opens on them
 * at once and the network only brings what is new.
 *
 * Never a source of truth: whatever the server answers replaces it. Everything
 * is filed under the account it belongs to, dropped on sign-out, and anything
 * left by another account is dropped on the next read. A browser that refuses
 * storage (private windows) just behaves as if nothing was saved.
 */
const DB = 'influnet-chat';
const STORE = 'saved';
const MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;

interface Row {
  key: string;
  userId: string;
  name: string;
  at: number;
  data: unknown;
}

/** After a sign-out nothing is written again until an account reads its own. */
let closed = false;
let opening: Promise<IDBDatabase | null> | null = null;

function open(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  opening ??= new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'key' });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return opening;
}

/** One transaction; resolves when it is done, and quietly when it fails. */
async function run(mode: IDBTransactionMode, work: (store: IDBObjectStore) => void): Promise<void> {
  const db = await open();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE, mode);
      tx.oncomplete = tx.onerror = tx.onabort = () => resolve();
      work(tx.objectStore(STORE));
    } catch {
      resolve();
    }
  });
}

/** Everything saved for this account, by name. */
export async function readSavedChats(userId: string): Promise<Map<string, unknown>> {
  closed = false;
  const found = new Map<string, unknown>();
  await run('readwrite', (store) => {
    const req = store.getAll();
    req.onsuccess = () => {
      for (const row of req.result as Row[]) {
        if (row.userId === userId && Date.now() - row.at < MAX_AGE_MS) found.set(row.name, row.data);
        else store.delete(row.key);
      }
    };
  });
  return found;
}

export function saveChat(userId: string, name: string, data: unknown): Promise<void> {
  if (closed) return Promise.resolve();
  return run('readwrite', (store) => {
    store.put({ key: `${userId}:${name}`, userId, name, at: Date.now(), data } satisfies Row);
  });
}

export function dropSavedChat(userId: string, name: string): Promise<void> {
  return run('readwrite', (store) => {
    store.delete(`${userId}:${name}`);
  });
}

/** Sign-out: nothing of this person's chats stays in the browser. */
export function clearSavedChats(): Promise<void> {
  closed = true;
  return run('readwrite', (store) => {
    store.clear();
  });
}
