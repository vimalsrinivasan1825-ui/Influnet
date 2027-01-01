/**
 * The card for this opening, and what a new creator still has to do (migration
 * 245). The server decides both: which card is due, how often, and whether the
 * creator is locked until their Instagram is verified. Nothing is decided here.
 */
import type { AppCard, CreatorSetup } from '@influnet/core';
import { create } from 'zustand';
import { endpoints } from './api';
import { featuresSeen } from './feature-seen';
import { loadInstagramFound } from './instagram-found';
import { readSnapshot, writeSnapshot } from './boot-cache';
import { refreshLevelUp } from './level-up';

const SNAPSHOT = 'creator-setup';

interface Store {
  userId: string | null;
  /** Null for a brand, and while the server is too old to know. */
  setup: CreatorSetup | null;
  /** `setup` is the server's answer, not the copy kept from last time. */
  fresh: boolean;
  card: AppCard | null;
  /** The design for their topic, just earned. The host shows it at the next quiet moment on Home. */
  gift: AppCard | null;
}
export const useAppCards = create<Store>(() => ({ userId: null, setup: null, fresh: false, card: null, gift: null }));

let latest = 0;
/** Asks the server. Returns the card that is due; only the host puts it on the screen. */
export async function askAppCards(): Promise<AppCard | null> {
  const { userId } = useAppCards.getState();
  if (!userId) return null;
  const mine = ++latest;
  const res = await endpoints.appCards<{ card: AppCard | null; setup: CreatorSetup | null }>(await featuresSeen(userId)).catch(() => null);
  if (!res?.ok || !res.data || mine !== latest || useAppCards.getState().userId !== userId) return null;
  useAppCards.setState({ setup: res.data.setup, fresh: true });
  writeSnapshot(userId, SNAPSHOT, res.data.setup);
  // Kept for the host whoever asked: it is often saving the last thing that asks, and the
  // next look would be ten minutes away.
  const gift = res.data.card?.need === 'niche_design' ? res.data.card : null;
  useAppCards.setState({ gift });
  return gift ? null : res.data.card;
}

export async function setAppCardsUser(userId: string | null) {
  if (useAppCards.getState().userId === userId) return;
  latest++;
  void loadInstagramFound(userId);
  useAppCards.setState({ userId, setup: null, fresh: false, card: null, gift: null });
  if (!userId) return;
  const saved = await readSnapshot<CreatorSetup>(userId, SNAPSHOT);
  if (saved && useAppCards.getState().userId === userId && !useAppCards.getState().setup) useAppCards.setState({ setup: saved });
}

/** After filling something in or verifying: the stars it paid, and the list. */
export async function refreshSetup() {
  await Promise.all([refreshLevelUp(), askAppCards()]);
}

/** A creator who has to verify Instagram first: from the short signup, or their name was verified by its owner. */
export const useInstagramLocked = () => useAppCards((s) => s.setup?.locked === true);
/** Something is left to do from the short signup. */
export const setupOpen = (s: CreatorSetup | null) => !!s && (s.locked || (s.short && s.items.some((i) => !i.done)));
