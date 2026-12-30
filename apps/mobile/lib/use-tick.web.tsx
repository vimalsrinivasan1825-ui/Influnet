/** The website's version: the page itself makes the sound. */
import { useCallback, useEffect, useRef } from 'react';
import { TICK_GAP, TICK_JS } from './tick-page';

export function useTick() {
  const last = useRef(0);
  useEffect(() => { new Function(TICK_JS)(); }, []);
  const tick = useCallback(() => {
    const now = Date.now();
    if (now - last.current < TICK_GAP) return;
    last.current = now;
    (window as unknown as { __tick?: () => void }).__tick?.();
  }, []);
  return { tick, sound: null };
}
