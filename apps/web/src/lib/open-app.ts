/** Opening the phone app from the website, on the creator the visitor came for. */
import { APP_STORE_URL, androidLink, appLink, playStoreLink } from '@influnet/core';

/** The creator a signup was started for: `next` is their request form. */
export function creatorInNext(next: string | null | undefined): string | null {
  return /^\/dashboard\/requests\/new\?(?:.*&)?to=([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:&|$)/i.exec(next ?? '')?.[1] ?? null;
}

/** Has the app, or can install it. Tablets too. */
export const canHaveApp = (userAgent: string | null | undefined) => /android|iphone|ipad|ipod/i.test(userAgent ?? '');

export const isAndroid = () => /android/i.test(navigator.userAgent);

/** Opens the app; when nothing happens, its page in the store. */
export function openOrInstall(creator: string | null): void {
  const android = isAndroid();
  const timer = window.setTimeout(() => {
    if (document.visibilityState === 'visible') window.location.href = android ? playStoreLink(creator) : APP_STORE_URL;
  }, 1600);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && window.clearTimeout(timer), { once: true });
  // Some browsers inside other apps refuse the address. The timer still opens the store.
  window.location.href = android ? androidLink(creator) : creator ? appLink(creator) : 'influnet://';
}
