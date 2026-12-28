/**
 * AsyncStorage over localStorage. The signed-in accounts go under the names the
 * website uses (apps/web/src/lib/web-accounts.ts), so an account added on either
 * side is in both switchers.
 */
const webKey = (key: string) =>
  key === 'influnet:acct-index' ? 'influnet:web-accounts' : key.replace(/^influnet:acct:/, 'influnet:web-acct:');
const appKey = (key: string) =>
  key === 'influnet:web-accounts' ? 'influnet:acct-index' : key.replace(/^influnet:web-acct:/, 'influnet:acct:');

const AsyncStorage = {
  getItem: async (key: string): Promise<string | null> => localStorage.getItem(webKey(key)),
  setItem: async (key: string, value: string): Promise<void> => localStorage.setItem(webKey(key), value),
  removeItem: async (key: string): Promise<void> => localStorage.removeItem(webKey(key)),
  getAllKeys: async (): Promise<string[]> => Object.keys(localStorage).map(appKey),
  multiGet: async (keys: string[]): Promise<[string, string | null][]> => keys.map((k) => [k, localStorage.getItem(webKey(k))]),
  multiSet: async (pairs: [string, string][]): Promise<void> => pairs.forEach(([k, v]) => localStorage.setItem(webKey(k), v)),
  multiRemove: async (keys: string[]): Promise<void> => keys.forEach((k) => localStorage.removeItem(webKey(k))),
};

export default AsyncStorage;
