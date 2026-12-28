/**
 * A payment page takes over this tab, so its own "back" works and no pop-up
 * blocker is involved. Everything else opens beside the app, unless the browser
 * refuses a second tab (in-app browsers do).
 */
export function openUrl(url: string) {
  const to = new URL(url, window.location.origin);
  const web = to.protocol === 'https:' || to.protocol === 'http:';
  const ours = to.origin === window.location.origin && /^\/(pay|dashboard|login)(\/|$)/.test(to.pathname);
  // mailto:, tel:, upi: and the like are handed to the phone from this tab.
  if (!web || ours) return window.location.assign(to.href);
  const tab = window.open(to.href, '_blank');
  if (tab) tab.opener = null;
  else window.location.assign(to.href);
}
