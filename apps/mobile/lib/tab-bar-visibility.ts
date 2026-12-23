/**
 * Whether the floating tab bar is on screen.
 *
 * Scrolling down hides it, scrolling up brings it back, and it is always there
 * at the top and at the very end of a page. ScreenScroll reports the scroll;
 * components/floating-tab-bar.tsx slides the bar.
 *
 * With a screen reader on it never hides: there is no scroll gesture to bring
 * it back with, and navigation must stay reachable.
 */
import { AccessibilityInfo } from 'react-native';
import { create } from 'zustand';

/** Travel in one direction before the bar reacts, so a jittery thumb does not flicker it. */
const HIDE_AFTER = 16;
const SHOW_AFTER = 10;
/** Distance from either end that counts as being there. */
const EDGE = 24;
/** A page that barely scrolls keeps its bar. */
const MIN_SCROLL = 80;

interface TabBarVisibility {
  shown: boolean;
  setShown: (shown: boolean) => void;
}

export const useTabBarVisibility = create<TabBarVisibility>((set, get) => ({
  shown: true,
  setShown: (shown) => {
    if (get().shown !== shown) set({ shown });
  },
}));

let screenReader = false;
void AccessibilityInfo.isScreenReaderEnabled().then((on) => {
  screenReader = on;
});
AccessibilityInfo.addEventListener('screenReaderChanged', (on) => {
  screenReader = on;
  if (on) useTabBarVisibility.getState().setShown(true);
});

/** Where the current stretch of one-way scrolling began. */
export interface ScrollTrack {
  anchor: number;
  last: number;
}

/**
 * What one scroll event means for the bar: true shows it, false hides it, null
 * leaves it. Pure apart from moving `track` along.
 */
export function nextTabBarState(track: ScrollTrack, y: number, viewport: number, content: number): boolean | null {
  const end = content - viewport;
  // Turned round: measure from here.
  if ((y > track.last) !== (track.last > track.anchor)) track.anchor = track.last;
  track.last = y;
  if (end < MIN_SCROLL || y <= EDGE || y >= end - EDGE) return true;
  const travel = y - track.anchor;
  if (travel > HIDE_AFTER) return false;
  if (travel < -SHOW_AFTER) return true;
  return null;
}

export function reportTabScroll(track: ScrollTrack, y: number, viewport: number, content: number) {
  const next = screenReader ? true : nextTabBarState(track, y, viewport, content);
  if (next !== null) useTabBarVisibility.getState().setShown(next);
}
