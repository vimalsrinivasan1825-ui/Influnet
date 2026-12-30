/**
 * Which designs this creator has, and which one is on their page.
 *
 * TEST VERSION: kept on this phone only. No star is taken and the real page does
 * not change. Before this reaches real people the server has to own all three:
 * the price, the balance and what the public page draws. `designsOpen()` keeps
 * the screens out of the production app until then.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { API_BASE_URL } from '@/lib/supabase';
import { logger } from '@/lib/logger';
import { designById, type PageDesign } from './catalog';
import type { DesignKind } from '@influnet/core/page-designs';

export const designsOpen = () => /\/\/(dev\.influnet\.io|localhost|127\.0\.0\.1|192\.168\.)/.test(API_BASE_URL) || API_BASE_URL === '';

const keyFor = (userId: string) => `influnet.page-designs.test.${userId}`;

interface Saved {
  owned: DesignKind[];
  /** Null: the page they have today. */
  using: DesignKind | null;
}
interface DesignStore extends Saved {
  userId: string | null;
  load: (userId: string) => Promise<void>;
  unlock: (id: DesignKind) => void;
  use: (id: DesignKind | null) => void;
}

const EMPTY: Saved = { owned: [], using: null };

export const useDesigns = create<DesignStore>((set, get) => {
  const save = () => {
    const { userId, owned, using } = get();
    if (userId) void AsyncStorage.setItem(keyFor(userId), JSON.stringify({ owned, using })).catch((e) => logger.warn('page designs not saved', e));
  };
  return {
    userId: null,
    ...EMPTY,
    load: async (userId) => {
      if (get().userId === userId) return;
      set({ userId, ...EMPTY });
      const raw = await AsyncStorage.getItem(keyFor(userId)).catch(() => null);
      if (!raw || get().userId !== userId) return;
      try {
        const v = JSON.parse(raw) as Partial<Saved>;
        const owned = (v.owned ?? []).filter((id) => designById(id));
        set({ owned, using: v.using && designById(v.using) ? v.using : null });
      } catch {
        /* Not readable: start again. */
      }
    },
    unlock: (id) => {
      if (!get().owned.includes(id)) set({ owned: [...get().owned, id] });
      save();
    },
    use: (id) => {
      set({ using: id });
      save();
    },
  };
});

export const isMine = (d: PageDesign, owned: DesignKind[]) => d.stars === 0 || owned.includes(d.id);

/** What is left to spend. The total ever earned never goes down; only this does. */
export const starsLeft = (total: number, owned: DesignKind[]) => Math.max(0, total - owned.reduce((n, id) => n + (designById(id)?.stars ?? 0), 0));
