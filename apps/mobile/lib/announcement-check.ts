/**
 * Says "a broadcast has just reached this account": lib/realtime.ts calls it when
 * the row arrives, and <AnnouncementHost /> then asks for the card. No imports of
 * either, so the two do not depend on each other.
 */
import { create } from 'zustand';

export const useAnnouncementCheck = create<{ count: number }>(() => ({ count: 0 }));

export const checkAnnouncements = () => useAnnouncementCheck.setState((s) => ({ count: s.count + 1 }));
