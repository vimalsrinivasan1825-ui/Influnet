/**
 * "Your link is missing": when to say it. The server knows whether the Influnet link is
 * gone from Instagram (`setup.link`, migration 258); this only spaces the pop-up out,
 * once a day while the days run and every three days after the verification has ended.
 *
 * It is the first pop-up of an opening. `due` holds the others back; `sure` is the
 * server's answer from this opening, because the copy kept on the phone may be old and
 * nobody should be told their link is gone when they have put it back.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { LinkMissing } from '@influnet/core';
import { create } from 'zustand';
import { useAppCards } from './app-cards';
import { usePopupBusy } from './popup-busy';

const HOUR = 3600_000;
const EVERY = { removed: 20 * HOUR, paused: 72 * HOUR } as const;
/** The others are not held back longer than this for an answer that does not come. */
const HOLD = 6000;

export const useLinkRemoved = create<{ due: LinkMissing | null; sure: boolean; up: boolean }>(() => ({ due: null, sure: false, up: false }));

const keyFor = (userId: string) => `influnet.link-removed.v1.${userId}`;
let timer: ReturnType<typeof setTimeout> | undefined;

async function weigh() {
  const { userId, setup, fresh } = useAppCards.getState();
  const link = setup?.link ?? null;
  clearTimeout(timer);
  if (!userId || !link) {
    clearTimeout(counting);
    return useLinkRemoved.setState({ due: null, sure: false, up: false });
  }
  // Already on the screen: keep it there, with the newest words.
  if (useLinkRemoved.getState().up) return useLinkRemoved.setState({ due: link });
  let last: { state?: string; at?: number } | null = null;
  try {
    last = JSON.parse((await AsyncStorage.getItem(keyFor(userId))) ?? 'null');
  } catch { /* never shown, as far as we know */ }
  if (useLinkRemoved.getState().up || useAppCards.getState().setup?.link !== link || useAppCards.getState().userId !== userId) return;
  const wait = last?.state === link.state && Date.now() - (last.at ?? 0) < EVERY[link.state];
  useLinkRemoved.setState(wait ? { due: null, sure: false } : { due: link, sure: fresh });
  if (!wait && !fresh) timer = setTimeout(() => { if (!useLinkRemoved.getState().sure) useLinkRemoved.setState({ due: null }); }, HOLD);
}
useAppCards.subscribe((s, was) => { if (s.setup !== was.setup || s.userId !== was.userId) void weigh(); });

/** On the screen this long, it was seen. */
const SEEN = 1500;
let counted = false;
let counting: ReturnType<typeof setTimeout> | undefined;
function count() {
  clearTimeout(counting);
  if (counted) return;
  counted = true;
  const { userId, setup } = useAppCards.getState();
  if (userId && setup?.link) void AsyncStorage.setItem(keyFor(userId), JSON.stringify({ state: setup.link.state, at: Date.now() })).catch(() => {});
}

export function linkPopupShown() {
  counted = false;
  useLinkRemoved.setState({ up: true });
  clearTimeout(counting);
  counting = setTimeout(count, SEEN);
}
/** They answered it. */
export function closeLinkPopup() {
  if (useLinkRemoved.getState().up) count();
  useLinkRemoved.setState({ due: null, sure: false, up: false });
}
/** Something else took the screen. One nobody had time to read is still due. */
export function linkPopupAway() {
  clearTimeout(counting);
  if (!useLinkRemoved.getState().up) return;
  useLinkRemoved.setState(counted ? { due: null, sure: false, up: false } : { up: false });
}

/** True while another pop-up must wait: for this one, or for the notifications card. One already on the screen is never taken away. */
export function useHeldForLink() {
  const { due, up } = useLinkRemoved();
  const open = usePopupBusy((s) => s.open > 0);
  const asking = usePopupBusy((s) => s.asking);
  return asking || (!!due && (up || !open));
}
