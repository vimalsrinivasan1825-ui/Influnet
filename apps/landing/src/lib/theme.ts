// Light / dark for the reading pages (/nodm and /blog). Light is the default.
// The choice sits on <html data-theme>; only `.themed` areas react to it
// (globals.css), so the creator and brand pages look the same either way.
export type Theme = 'light' | 'dark';

export const THEME_KEY = 'influnet.theme';
const EVENT = 'influnet:theme';

export function readTheme(): Theme {
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
}

export function setTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Blocked storage: the choice still holds until the page is reloaded.
  }
  window.dispatchEvent(new Event(EVENT));
}

export function onThemeChange(cb: () => void) {
  window.addEventListener(EVENT, cb);
  return () => window.removeEventListener(EVENT, cb);
}
