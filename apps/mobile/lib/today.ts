/**
 * "Your day": the card that greets someone when they open the app and something
 * is waiting on them. Home works out what is waiting and hands it over here; the
 * card itself is drawn over everything by components/today-card.tsx.
 *
 * It shows at most once per opening (when the app starts, or comes back after a
 * while away), and only when something on it is new since it last showed. Home
 * lists the same things all the time, so repeating them would only be in the way.
 */
import type { ImageSourcePropType } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { logger } from './logger';
import { hasNews, parseSeen, sawAll, type Seen, type Waitlist } from './today-seen';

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
  /** The same list by id, to tell what is new. Null until Home has loaded. */
  now: Waitlist | null;
  /** What the card has shown before. Null until read from the phone. */
  seen: Seen | null;
  /** The app was opened and the card has not been shown or passed over yet. */
  due: boolean;
  /** The card was shown and closed. */
  close: () => void;
  /** Passed over for this opening, unseen: what is new is still new next time. */
  pass: () => void;
}

export const useToday = create<TodayStore>((set) => ({
  items: [],
  now: null,
  seen: null,
  due: true,
  close: () => {
    set({ due: false });
    // Not before: the card is on screen because of what it has not yet shown.
    const { seen, now } = useToday.getState();
    if (!seen || !now) return;
    const next = sawAll(seen, now);
    set({ seen: next });
    save(next);
  },
  pass: () => set({ due: false }),
}));

/** Is the card up, or about to be? */
export const greets = (s: TodayStore) =>
  s.due && s.items.length > 0 && !!s.seen && !!s.now && hasNews(s.seen, s.now);

const keyFor = (userId: string) => `influnet.today.v1.${userId}`;
let owner: string | null = null;

function save(seen: Seen) {
  if (!owner) return;
  AsyncStorage.setItem(keyFor(owner), JSON.stringify(seen)).catch((err) => logger.warn('[today] not saved', { err }));
}

/** Nothing new: drop what has been dealt with, so it counts as new if it returns. */
function settle() {
  const { seen, now } = useToday.getState();
  if (!seen || !now || hasNews(seen, now)) return;
  const next = sawAll(seen, now);
  if (JSON.stringify(next) === JSON.stringify(seen)) return;
  useToday.setState({ seen: next });
  save(next);
}

/** Home knows what is waiting. An empty list counts: nothing is, so nothing shows. */
export function offerToday(items: TodayItem[], now: Waitlist) {
  useToday.setState({ items, now });
  settle();
}

/** The card is on screen. Saved now, so closing the app instead of the card counts. */
export function shownToday() {
  const { seen, now } = useToday.getState();
  if (seen && now) save(sawAll(seen, now));
}

/** The app was opened again. */
export const openedAgain = () => useToday.setState({ due: true });

/** Signed in, out or switched account: the next person's list is not known yet. */
export async function startToday(userId: string | null) {
  owner = userId;
  useToday.setState({ items: [], now: null, seen: null, due: true });
  if (!userId) return;
  const raw = await AsyncStorage.getItem(keyFor(userId)).catch(() => null);
  if (owner !== userId) return;
  useToday.setState({ seen: parseSeen(raw) });
  settle();
}
