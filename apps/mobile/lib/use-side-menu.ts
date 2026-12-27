/**
 * The side menu, opened by the profile photo at the top left of every tab.
 *
 * It is mounted once, in the tab layout, and stays there out of sight. Building
 * it on the tap (a badge, its moving background, every row) held the first frame
 * back by about half a second.
 *
 * `menuAt` is how far in it is, 0 to 1. The tap moves it directly, so the slide
 * does not wait for React to draw anything; `open` and `settled` follow.
 */
import { create } from 'zustand';
import { Easing, makeMutable, runOnJS, withTiming } from 'react-native-reanimated';

export const menuAt = makeMutable(0);
const GLIDE = Easing.bezier(0.22, 1, 0.36, 1);

interface SideMenuState {
  open: boolean;
  /** Fully in. What moves inside it waits for this, so the slide has the phone to itself. */
  settled: boolean;
}
export const useSideMenu = create<SideMenuState>(() => ({ open: false, settled: false }));

/** Only if it is still open: it can be closed on its way in. */
const settle = () => useSideMenu.setState((s) => (s.open ? { settled: true } : s));

export function openSideMenu() {
  menuAt.value = withTiming(1, { duration: 280, easing: GLIDE }, (done) => {
    if (done) runOnJS(settle)();
  });
  useSideMenu.setState({ open: true });
}

export function closeSideMenu() {
  menuAt.value = withTiming(0, { duration: 220, easing: GLIDE });
  useSideMenu.setState({ open: false, settled: false });
}
