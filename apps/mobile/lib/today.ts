/**
 * "Your day": the card that greets someone when they open the app and something
 * is waiting on them. Home works out what is waiting and hands it over here; the
 * card itself is drawn over everything by components/today-card.tsx.
 *
 * It shows once per opening, not once per visit to Home: when the app starts, and
 * when it comes back after being away for a while.
 */
import type { ImageSourcePropType } from 'react-native';
import { create } from 'zustand';

export interface TodayItem {
  key: string;
  art: ImageSourcePropType;
  title: string;
  body: string;
  button: string;
  onPress: () => void;
}

/** Away for less than this and the card stays shut: they only checked a message. */
export const AWAY_MS = 30 * 60_000;

interface TodayStore {
  items: TodayItem[];
  /** The app was opened and the card has not been shown or passed over yet. */
  due: boolean;
  close: () => void;
}

export const useToday = create<TodayStore>((set) => ({
  items: [],
  due: true,
  close: () => set({ due: false }),
}));

/** Home knows what is waiting. An empty list counts: nothing is, so nothing shows. */
export const offerToday = (items: TodayItem[]) => useToday.setState({ items });
/** The app was opened again. */
export const openedAgain = () => useToday.setState({ due: true });
/** Signed out or switched account: the next person's list is not known yet. */
export const forgetToday = () => useToday.setState({ items: [], due: true });
