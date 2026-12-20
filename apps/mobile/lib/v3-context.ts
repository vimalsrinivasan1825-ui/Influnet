import { createContext, useContext } from 'react';

/** True inside a v3 sign-up/sign-in screen, so `Field` draws the v3 input.
 *  `compact` is true while the keyboard is up: fields tighten so a dense step fits without scrolling. */
export const V3Context = createContext<{ accent: string; compact?: boolean } | null>(null);
export const useV3Context = () => useContext(V3Context);
