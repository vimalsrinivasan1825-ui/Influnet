/**
 * The side menu, opened by the profile photo at the top left of every tab.
 *
 * It is mounted once, in the tab layout, and stays there out of sight. Building
 * it on the tap (badges, every row) held the first frame back by half a second.
 *
 * `shown` is the one switch for "can be seen" AND "takes taps". They used to be
 * separate, the drawn position on the UI thread and the taps in React, and when
 * they fell out of step the menu stood there while every tap went through it to
 * Home (2026-12-28). `menuAt` only says how far in it is, 0 to 1.
 */
import { create } from 'zustand';
import { Easing, makeMutable, withTiming } from 'react-native-reanimated';

export const OPEN_MS = 360;
export const CLOSE_MS = 240;
/** For the last frames to be drawn before what follows starts. */
const REST = 50;
/** Moves off gently and settles, so the slide is seen and not just its end. */
const SLIDE = Easing.bezier(0.32, 0.72, 0, 1);

export const menuAt = makeMutable(0);

interface SideMenuState {
  /** Where it is going. */
  open: boolean;
  /** On screen, on its way in or out included: seen, and takes every tap. */
  shown: boolean;
  /** Fully in. What moves inside it waits for this, so the slide has the phone to itself. */
  settled: boolean;
}
const SHUT: SideMenuState = { open: false, shown: false, settled: false };
export const useSideMenu = create<SideMenuState>(() => SHUT);

let timer: ReturnType<typeof setTimeout> | undefined;

/** Called by the menu once React has drawn the change, so nothing is still being laid out as it moves. */
export function slideMenu(open: boolean) {
  menuAt.value = withTiming(open ? 1 : 0, { duration: open ? OPEN_MS : CLOSE_MS, easing: SLIDE });
}

export function openSideMenu() {
  if (useSideMenu.getState().open) return;
  clearTimeout(timer);
  useSideMenu.setState({ open: true, shown: true });
  timer = setTimeout(() => useSideMenu.setState({ settled: true }), OPEN_MS + REST);
}

/** `then` runs once it is out of sight: a screen opened any earlier covers the menu half way. */
export function closeSideMenu(then?: () => void) {
  if (!useSideMenu.getState().open) return;
  clearTimeout(timer);
  useSideMenu.setState({ open: false, settled: false });
  timer = setTimeout(() => {
    useSideMenu.setState(SHUT);
    then?.();
  }, CLOSE_MS + REST);
}

/** The finger let go: finish what it was doing. */
export function dropMenu(away: boolean) {
  if (away) closeSideMenu();
  else if (useSideMenu.getState().open) slideMenu(true);
}

/** Sign-out or another account: gone at once. */
export function resetSideMenu() {
  clearTimeout(timer);
  menuAt.value = 0;
  useSideMenu.setState(SHUT);
}
