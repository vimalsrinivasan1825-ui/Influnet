/**
 * iPhones whose app is too old to update itself.
 *
 * An update sent over the air only reaches the App Store version it was made for, so
 * an iPhone on 1.0.2 gets nothing new until its owner updates in the App Store. Those
 * phones get a card saying so at each opening (asked for by the owner 2026-12-31), and
 * the admin console can send them a notification. Android's newest store version is the
 * one everybody has, so nothing is asked there.
 *
 * Raise this only when a newer version is out in the App Store, never before: the card
 * would send people to a store that has nothing for them.
 */
export const IPHONE_APP_WANTED = '1.0.3';
export const APP_STORE_URL = 'https://apps.apple.com/app/id6793490788';

const parts = (v: string) => v.split('.').map((n) => parseInt(n, 10) || 0);

function olderThan(version: string, wanted: string): boolean {
  const [a, b] = [parts(version), parts(wanted)];
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) < (b[i] ?? 0);
  }
  return false;
}

/** `live`: the app from the App Store. A test build is not updated there. An unknown version is left alone. */
export function needsAppStore(input: { platform: string; live: boolean; version: string | null | undefined }): boolean {
  return input.platform === 'ios' && input.live && !!input.version && /^\d/.test(input.version) && olderThan(input.version, IPHONE_APP_WANTED);
}
