/**
 * The coloured top of Home: its colours per level badge, and how tall it is.
 *
 * Colours are deeper than LEVELS[].tint in @influnet/core: those sit behind dark
 * words on a card, these sit behind white ones.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, useWindowDimensions, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSharedValue, type SharedValue } from 'react-native-reanimated';
import { create } from 'zustand';

export interface HeroLook {
  /** Which background motion plays: a LEVELS key, or `brand`. */
  key: string;
  light: string;
  deep: string;
  /** What moves over the ground, and the light behind the picture. */
  glow: string;
}

const LOOKS: Record<string, HeroLook> = {
  debut: { key: 'debut', light: '#DB4A78', deep: '#B02F5A', glow: '#FFB3C7' },
  on_the_radar: { key: 'on_the_radar', light: '#0F8177', deep: '#07514C', glow: '#7CF0DD' },
  scroll_stopper: { key: 'scroll_stopper', light: '#2A62DC', deep: '#143A98', glow: '#A5C5FF' },
  crowd_puller: { key: 'crowd_puller', light: '#C32242', deep: '#7F0F26', glow: '#FFB48A' },
  trendsetter: { key: 'trendsetter', light: '#7D3FD0', deep: '#4C1D92', glow: '#DDBDFF' },
  blaze: { key: 'blaze', light: '#C8480F', deep: '#7E2205', glow: '#FFC45C' },
  vip: { key: 'vip', light: '#2B2620', deep: '#0F0D0A', glow: '#F1CF7C' },
  superstar: { key: 'superstar', light: '#1F4AC2', deep: '#0E2775', glow: '#FFD970' },
  titan: { key: 'titan', light: '#14678A', deep: '#08303F', glow: '#7FE6FF' },
  goat: { key: 'goat', light: '#94600A', deep: '#573304', glow: '#FFE08A' },
  brand: { key: 'brand', light: '#6B35D9', deep: '#421594', glow: '#D8C2FF' },
};

/** A creator with no level yet gets the first one's colours. A brand has no badge. */
export function heroLook(isCreator: boolean, level?: string | null): HeroLook {
  if (!isCreator) return LOOKS.brand;
  return LOOKS[level ?? 'debut'] ?? LOOKS.debut;
}

/** Of the screen, top to bottom. */
const SHARE = 0.35;
/** The logo row, under the status bar. */
const BAR = 50;
/** Colour left under the logo row once scrolled, so the cards do not touch it. */
export const FOLD_FOOT = 16;
/** A title, a line and a button. */
const STAGE = 86;
/** Under the slides: the progress dots. */
export const HERO_FOOT = 18;

export interface HeroSize {
  height: number;
  /** What stays on screen once the page is scrolled: status bar and logo row. */
  fold: number;
  /** Room for a slide. */
  stage: number;
}

/** Just over a third of the screen, unless the phone is too short to fit a slide in that. */
export function useHeroSize(): HeroSize {
  const { height, fontScale } = useWindowDimensions();
  const { top } = useSafeAreaInsets();
  const fold = top + BAR;
  // Words grow with the phone's text size, up to the cap in ui/text.tsx.
  const least = STAGE + (Math.min(1.15, Math.max(1, fontScale)) - 1) * 60;
  const total = Math.round(Math.max(height * SHARE, fold + least + HERO_FOOT));
  return { height: total, fold, stage: total - fold - HERO_FOOT };
}

/** Home's logo, where the opening animation has to put it down (home-header.tsx draws it here). */
export function homeLogoSpot(width: number, top: number, screenPad: number) {
  const small = width < 350;
  const disc = small ? 34 : 42;
  const pad = small ? 14 : screenPad;
  return { disc, mark: small ? 22 : 27, pad, x: width - pad - disc / 2, y: top + BAR - 4 - 42 / 2 };
}

export interface HeroScroll {
  /** Give this to ScreenScroll as `offset`. */
  y: Animated.Value;
  /** The page is moving. The top holds still meanwhile, so the scroll has the phone to itself. */
  moving: SharedValue<boolean>;
  onScroll: (e: NativeSyntheticEvent<NativeScrollEvent>) => void;
}

/** Only the logo row is left on screen. Apart from the screen, so a change redraws the top alone. */
export const useHeroFolded = create<{ folded: boolean }>(() => ({ folded: false }));

/** No scroll event for this long means it has stopped. */
const STOPPED = 160;

export function useHeroScroll({ height, fold }: HeroSize): HeroScroll {
  const [y] = useState(() => new Animated.Value(0));
  const moving = useSharedValue(false);
  const now = useRef<{ at: number; busy: boolean; timer?: ReturnType<typeof setTimeout> }>({ at: 0, busy: false });
  useEffect(() => {
    const live = now.current;
    return () => clearTimeout(live.timer);
  }, []);
  const onScroll = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      const live = now.current;
      live.at = e.nativeEvent.contentOffset.y;
      if (!live.busy) {
        live.busy = true;
        moving.value = true;
      }
      clearTimeout(live.timer);
      live.timer = setTimeout(() => {
        live.busy = false;
        moving.value = false;
        const folded = live.at > height - fold - FOLD_FOOT;
        if (useHeroFolded.getState().folded !== folded) useHeroFolded.setState({ folded });
      }, STOPPED);
    },
    [height, fold, moving],
  );
  return useMemo(() => ({ y, moving, onScroll }), [y, moving, onScroll]);
}
