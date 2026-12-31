/**
 * How much of Home has been built. It opens with what the first screen shows; the
 * rest is built, and its data asked for, about a screen before the reader gets there.
 */
import { startTransition, useEffect, useMemo, useRef } from 'react';
import type { LayoutChangeEvent, NativeScrollEvent, NativeSyntheticEvent } from 'react-native';
import { create } from 'zustand';
import { usePopupBusy } from './popup-busy';

/** The first part is always there, so parts count from 2. */
const LAST_PART = 4;
/** How far ahead to build, in screens. */
const AHEAD = 1.1;
/** Between two parts, so they come one by one. */
const PAUSE = 250;

export const useHomeReach = create<{ reached: number }>(() => ({ reached: 1 }));

/** Give what it returns to the page. `ready` once the page shows its content, not its loading state. */
export function useHomeReachScroll(ready: boolean) {
  const at = useRef({ y: 0, viewport: 0, content: 0, asked: 0, ready, timer: undefined as ReturnType<typeof setTimeout> | undefined });
  at.current.ready = ready;
  const handlers = useMemo(() => {
    const look = () => {
      const p = at.current;
      const { reached } = useHomeReach.getState();
      if (!p.ready || !p.viewport || reached >= LAST_PART) return;
      if (p.content - p.y - p.viewport > p.viewport * AHEAD) return;
      clearTimeout(p.timer);
      // Not under a pop-up: building a part there takes frames from what is being watched.
      if (usePopupBusy.getState().open) {
        p.timer = setTimeout(look, PAUSE);
        return;
      }
      const wait = p.asked + PAUSE - Date.now();
      if (wait > 0) {
        p.timer = setTimeout(look, wait);
        return;
      }
      p.asked = Date.now();
      // Interruptible, so it gives way to the finger.
      startTransition(() => useHomeReach.setState({ reached: reached + 1 }));
      // The new part may be no taller than its shapes, and then nothing else would ask.
      p.timer = setTimeout(look, PAUSE);
    };
    return {
      look,
      onScroll: (e: NativeSyntheticEvent<NativeScrollEvent>) => {
        at.current.y = e.nativeEvent.contentOffset.y;
        look();
      },
      onContentSizeChange: (_w: number, h: number) => {
        at.current.content = h;
        look();
      },
      onLayout: (e: LayoutChangeEvent) => {
        at.current.viewport = e.nativeEvent.layout.height;
        look();
      },
    };
  }, []);
  useEffect(() => {
    // The first screen gets the phone to itself while it comes in.
    if (ready) at.current.timer = setTimeout(handlers.look, 500);
  }, [ready, handlers]);
  useEffect(() => {
    const p = at.current;
    return () => {
      clearTimeout(p.timer);
      useHomeReach.setState({ reached: 1 });
    };
  }, []);
  return handlers;
}
