/**
 * The side menu, opened by the profile photo at the top left of every tab.
 *
 * It is mounted once, in the tab layout. `closing` is the slide back out: the
 * menu is still drawn, and is taken away when that has finished.
 */
import { create } from 'zustand';

interface SideMenuState {
  phase: 'closed' | 'open' | 'closing';
  open: () => void;
  close: () => void;
}

export const useSideMenu = create<SideMenuState>((set) => ({
  phase: 'closed',
  open: () => set({ phase: 'open' }),
  close: () => set((s) => (s.phase === 'open' ? { phase: 'closing' } : s)),
}));

/** The slide out is over, unless it was opened again on the way. */
export const sideMenuGone = () => useSideMenu.setState((s) => (s.phase === 'closing' ? { phase: 'closed' } : s));
