/**
 * The creator's level, stars and badges (migration 216), held once for the app.
 *
 * The server decides everything. This store asks, keeps the last answer on disk
 * so Home opens with the card already drawn, and queues the "+5 stars" pill for
 * whatever the answer says was just earned.
 *
 * `levelUp` is null when the game is switched off, for a brand, and before the
 * first answer. Every Level Up surface draws nothing then.
 */
import { create } from 'zustand';
import { nextCelebration, openCardDue, starReason, type LevelUp, type StarRow } from '@influnet/core';
import type { ApiResult } from '@influnet/api';
import { endpoints } from './api';
import { readSnapshot, writeSnapshot } from './boot-cache';
import { useSession } from './session';

const SNAPSHOT = 'level-up';
/** The India day today's star was last shown popping on this phone. */
const CARD_DAY = 'level-card-day';
type Answer = { enabled: boolean; levelUp: LevelUp | null };

export interface StarToast {
  id: number;
  points: number;
  reason: string;
}

interface LevelUpStore {
  /** Whose answer this is. A late reply for the previous account is dropped. */
  userId: string | null;
  levelUp: LevelUp | null;
  toast: StarToast | null;
  clearToast: (id: number) => void;
  /** Today's star is waiting to pop, or is on screen. */
  card: boolean;
  closeCard: () => void;
  /** Today's check-in has been answered or has failed: the star is up, or is not coming. */
  asked: boolean;
}

export const useLevelUp = create<LevelUpStore>((set) => ({
  userId: null,
  levelUp: null,
  toast: null,
  clearToast: (id) => set((s) => (s.toast?.id === id ? { toast: null } : s)),
  card: false,
  closeCard: () => set({ card: false }),
  asked: false,
}));

/** Today in India, where the server's day turns over. */
export const indiaDay = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);

let toastId = 0;
let checkedInDay: string | null = null;
let latest = 0;
/** Watched on this phone. An answer already on its way when a celebration closes
 *  still calls it new, and would play it again. */
let watched: { level: number; badges: Set<string> } = { level: 0, badges: new Set() };

const withWatched = (l: LevelUp): LevelUp => ({
  ...l,
  celebrated_level: Math.max(l.celebrated_level, watched.level),
  badges: l.badges.map((b) => (watched.badges.has(b.key) ? { ...b, new: false } : b)),
});

function toastFor(stars: StarRow[], previous: StarToast | null): StarToast | null {
  const points = stars.reduce((n, s) => n + s.points, 0) + (previous?.points ?? 0);
  if (points <= 0) return previous;
  const [first, ...more] = stars;
  const reason =
    previous || more.length ? `For ${stars.length + (previous ? 1 : 0)} things you did` : starReason(first);
  return { id: ++toastId, points, reason };
}

async function ask(call: () => Promise<ApiResult<Answer>>): Promise<boolean> {
  const { userId } = useLevelUp.getState();
  if (!userId) return false;
  const mine = ++latest;
  const res = await call().catch(() => null);
  if (!res?.ok || !res.data || useLevelUp.getState().userId !== userId) return false;
  const levelUp = res.data.levelUp && withWatched(res.data.levelUp);
  const stars = levelUp?.new_stars ?? [];
  useLevelUp.setState((s) => ({
    // Two calls can cross. The newest one started wins the numbers, but stars are
    // announced by whichever call was paid them.
    ...(mine === latest ? { levelUp } : null),
    // The first meeting shows the whole star count itself.
    toast: stars.length && levelUp && levelUp.celebrated_level > 0 ? toastFor(stars, s.toast) : s.toast,
  }));
  if (mine === latest) writeSnapshot(userId, SNAPSHOT, levelUp && { ...levelUp, new_stars: [] });
  return true;
}

/** Follow the signed-in account. Null for a brand, an admin, or signed out. */
export async function setLevelUpUser(userId: string | null): Promise<void> {
  if (useLevelUp.getState().userId === userId) return;
  checkedInDay = null;
  watched = { level: 0, badges: new Set() };
  useLevelUp.setState({ userId, levelUp: null, toast: null, card: false, asked: false });
  if (!userId) return;
  const saved = await readSnapshot<LevelUp>(userId, SNAPSHOT);
  if (saved && useLevelUp.getState().userId === userId && !useLevelUp.getState().levelUp) {
    useLevelUp.setState({ levelUp: saved });
  }
}

/** The app was opened or came back: collect today's star, once a day. */
export async function checkInLevelUp(): Promise<void> {
  await checkIn();
  useLevelUp.setState({ asked: true });
}

async function checkIn(): Promise<void> {
  const day = indiaDay();
  if (checkedInDay === day) return refreshLevelUp();
  const ok = await ask(() => endpoints.levelUpCheckIn<Answer>());
  if (!ok) return;
  checkedInDay = day;
  const { userId, levelUp } = useLevelUp.getState();
  if (!userId || !levelUp?.stars.opened_today) return;
  const last = await readSnapshot<string>(userId, CARD_DAY);
  if (useLevelUp.getState().userId !== userId || !openCardDue(last, day)) return;
  // A celebration is about to say all of this, and louder.
  if (nextCelebration(useLevelUp.getState().levelUp)) writeSnapshot(userId, CARD_DAY, day);
  else useLevelUp.setState({ card: true });
}

/** The star at the top of Home was tapped. */
export const openStreak = () => useLevelUp.setState({ card: true });

/** The star popped: not again today by itself, however the app is closed. */
export function streakShown(): void {
  const { userId } = useLevelUp.getState();
  if (userId) writeSnapshot(userId, CARD_DAY, indiaDay());
}

/** Call after anything that can earn: a reply, new work, a verified account. */
export async function refreshLevelUp(): Promise<void> {
  await ask(() => endpoints.levelUp<Answer>());
}

/** These celebrations were watched. Local first: closing one must be instant. */
export function markLevelUpSeen(seen: { level?: number; badges?: string[] }): void {
  if (!seen.level && !seen.badges?.length) return;
  watched.level = Math.max(watched.level, seen.level ?? 0);
  seen.badges?.forEach((k) => watched.badges.add(k));
  useLevelUp.setState((s) => (s.levelUp ? { levelUp: withWatched(s.levelUp) } : s));
  // If this fails the celebration plays once more next time, which is fine.
  void endpoints.levelUpSeen(seen).catch(() => {});
}

/** The account the game is played by, or null. */
export const useLevelUpPlayer = () =>
  useSession((s) => (s.profile?.role === 'influencer' ? (s.session?.user.id ?? null) : null));
