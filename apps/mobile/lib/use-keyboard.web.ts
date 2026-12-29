/**
 * The browser's half of use-keyboard.ts. react-native-web never says that the
 * phone's keyboard opened, so screens kept their full-size layout in half the
 * space and the picture covered the fields.
 *
 * A browser does not announce it either: the keyboard is up when a field has
 * focus and the visible part of the page is much shorter than it was.
 */
import { useSyncExternalStore } from 'react';
import type { KeyboardMetrics } from './use-keyboard';

const HIDDEN: KeyboardMetrics = { top: Number.POSITIVE_INFINITY, height: 0, shown: false, duration: 250 };

/** Browser bars that come and go are shorter than this; every keyboard is taller. */
const LEAST = 130;

const view = window.visualViewport;
const visible = () => Math.round(view ? view.height * view.scale : window.innerHeight);

let metrics = HIDDEN;
let tallest = 0;
let width = 0;
const listeners = new Set<() => void>();

/** Something a keyboard types into, not a file button or a tick box. */
function typing() {
  const el = document.activeElement;
  if (el instanceof HTMLTextAreaElement) return true;
  if (el instanceof HTMLInputElement) return !/^(button|checkbox|color|file|image|radio|range|reset|submit)$/.test(el.type);
  return el instanceof HTMLElement && el.isContentEditable;
}

function read() {
  if (window.innerWidth !== width) {
    // Turned on its side: the old height says nothing about this one.
    width = window.innerWidth;
    tallest = 0;
  }
  const h = visible();
  tallest = Math.max(tallest, h, window.innerHeight);
  const height = tallest - h;
  // Focus only says that it opened. It is closed when the page grows back: a tap on a
  // button takes focus from the field before the tap is over, and a layout that moved
  // then would slide the button out from under the finger.
  const shown = height > LEAST && (metrics.shown || typing());
  if (shown === metrics.shown && (!shown || height === metrics.height)) return;
  // The page itself is already cut to what can be seen (platform-setup.web.ts), so
  // nothing has to be lifted: `top` stays out of reach and adds no padding.
  metrics = shown ? { ...HIDDEN, height, shown } : HIDDEN;
  listeners.forEach((l) => l());
}

read();
view?.addEventListener('resize', read);
window.addEventListener('resize', read);
document.addEventListener('focusin', read);

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

export function useKeyboard(): KeyboardMetrics {
  return useSyncExternalStore(subscribe, () => metrics, () => HIDDEN);
}
