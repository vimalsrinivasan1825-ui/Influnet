import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * 2026-12-28: the side menu stood open on screen while taps went through it to
 * Home, so "View profile" opened the badge page. Being seen and taking taps must
 * be one switch, and a screen may open only once the menu is out of sight.
 */
vi.mock('react-native-reanimated', () => ({
  Easing: { bezier: () => (x: number) => x },
  makeMutable: (value: number) => ({ value }),
  withTiming: (to: number) => to,
}));
vi.mock('../../../mobile/node_modules/react/index.js', () => import('react'));

interface Menu {
  CLOSE_MS: number;
  menuAt: { value: number };
  useSideMenu: { getState: () => { open: boolean; shown: boolean; settled: boolean } };
  openSideMenu: () => void;
  closeSideMenu: (then?: () => void) => void;
  dropMenu: (away: boolean) => void;
  resetSideMenu: () => void;
}
// Not a plain import: that would bring React Native's globals into the website's type check.
const menu = await vi.importActual<Menu>('../../../mobile/lib/use-side-menu');

const state = () => menu.useSideMenu.getState();

describe('side menu', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    menu.resetSideMenu();
  });
  afterEach(() => vi.useRealTimers());

  it('is on screen from the tap until it has slid all the way out', () => {
    menu.openSideMenu();
    expect(state()).toEqual({ open: true, shown: true, settled: false });
    vi.runAllTimers();
    expect(state().settled).toBe(true);
    menu.closeSideMenu();
    expect(state()).toEqual({ open: false, shown: true, settled: false });
    vi.advanceTimersByTime(menu.CLOSE_MS - 1);
    expect(state().shown).toBe(true);
    vi.runAllTimers();
    expect(state().shown).toBe(false);
  });

  it('opens the next screen once, and only when the menu is gone', () => {
    const go = vi.fn(() => expect(state().shown).toBe(false));
    menu.openSideMenu();
    vi.runAllTimers();
    menu.closeSideMenu(go);
    menu.closeSideMenu(go); // a double tap
    expect(go).not.toHaveBeenCalled();
    vi.runAllTimers();
    expect(go).toHaveBeenCalledTimes(1);
  });

  it('stays open and usable when opened again on its way out', () => {
    const go = vi.fn();
    menu.openSideMenu();
    menu.closeSideMenu(go);
    vi.advanceTimersByTime(100);
    menu.openSideMenu();
    vi.runAllTimers();
    expect(state()).toEqual({ open: true, shown: true, settled: true });
    expect(go).not.toHaveBeenCalled();
  });

  it('a finger lifted after it closed does not bring it back', () => {
    menu.openSideMenu();
    menu.closeSideMenu();
    menu.menuAt.value = 0;
    menu.dropMenu(false);
    expect(menu.menuAt.value).toBe(0);
    vi.runAllTimers();
    expect(state().shown).toBe(false);
  });
});
