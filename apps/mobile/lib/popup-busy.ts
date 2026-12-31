/** Whether a broadcast or the Pro payment card has the screen, so the app's own card waits. */
import { useEffect } from 'react';
import { create } from 'zustand';

export const usePopupBusy = create<{
  open: number;
  /** The notifications card or the App Store card is up (lib/push-prompt.ts, lib/store-update.ts): it is not covered by another. */
  asking: boolean;
}>(() => ({ open: 0, asking: false }));

/** Call in the pop-up that takes the screen. */
export function usePopupOpen(open: boolean) {
  useEffect(() => {
    if (!open) return;
    usePopupBusy.setState((s) => ({ open: s.open + 1 }));
    return () => usePopupBusy.setState((s) => ({ open: s.open - 1 }));
  }, [open]);
}

/** Renders nothing: for a host that returns early before it can call the hook. */
export function PopupOpen() {
  usePopupOpen(true);
  return null;
}
