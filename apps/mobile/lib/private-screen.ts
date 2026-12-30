/**
 * Keeps one screen out of screenshots, screen recordings and the app switcher.
 *
 * The blocking itself is native (expo-screen-capture). It is looked up, never
 * imported: an update by air reaches installed apps that do not have it, and
 * those fall back to the cover below plus the name across the preview.
 */
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { requireOptionalNativeModule } from 'expo';

const native = requireOptionalNativeModule<{ preventScreenCapture?: () => Promise<void>; allowScreenCapture?: () => Promise<void> }>('ExpoScreenCapture');

/** This installed app can really block a capture. */
export const CAN_BLOCK_CAPTURE = !!native?.preventScreenCapture && !!native.allowScreenCapture;

/** Two private screens can overlap for a moment while one replaces the other. */
let open = 0;

/** True while the screen should be covered: the app is in the background or in the switcher. */
export function usePrivateScreen(on: boolean): boolean {
  const [away, setAway] = useState(false);
  useEffect(() => {
    if (!on) return;
    const sub = AppState.addEventListener('change', (s) => setAway(s !== 'active'));
    if (++open === 1 && CAN_BLOCK_CAPTURE) void native!.preventScreenCapture!().catch(() => {});
    return () => {
      sub.remove();
      setAway(false);
      if (--open === 0 && CAN_BLOCK_CAPTURE) void native!.allowScreenCapture!().catch(() => {});
    };
  }, [on]);
  return on && away;
}
