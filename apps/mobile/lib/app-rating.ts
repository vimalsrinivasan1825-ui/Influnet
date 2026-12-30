/**
 * Asking for a store rating. The rules are in packages/core/src/app-rating.ts;
 * this keeps the count on the phone and opens the right store.
 *
 * ANDROID ONLY for the pop-up. Apple's rule 5.6.1 allows only its own rating
 * pop-up, which needs `expo-store-review` in a new build. Until then an iPhone
 * gets the "Rate Influnet" rows in the side menu and Settings, which Apple allows.
 */
import { useCallback } from 'react';
import { Linking, Platform } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { create } from 'zustand';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  APP_STORE_REVIEW_URL,
  PLAY_STORE_URL,
  parseAppRatingState,
  shouldAskForRating,
  withRatingDay,
  type AppRatingState,
} from '@influnet/core';
import { useAppCards } from './app-cards';
import { indiaDay, useLevelUp } from './level-up';
import { usePopupBusy } from './popup-busy';
import { usePushPromptStore } from './push-prompt';

const KEY = 'app-rating';
/** Long enough on Home for the daily card and any news to have shown first. */
const SETTLE_MS = 8_000;

const read = async () => parseAppRatingState(await AsyncStorage.getItem(KEY).catch(() => null));
const save = (s: AppRatingState) => AsyncStorage.setItem(KEY, JSON.stringify(s)).catch(() => {});

/** `rated`: they have been to the store from this phone, null until read. `asking`: the card is up. */
export const useAppRated = create<{ rated: boolean | null; asking: boolean }>(() => ({ rated: null, asking: false }));
void read().then((s) => useAppRated.setState({ rated: s.done }));

/** A new level or badge was just celebrated: a good moment to ask next. */
export async function noteGoodMoment(): Promise<void> {
  await save({ ...(await read()), goodAt: Date.now() });
}

/** Open the store's rating page and never ask this phone again. */
export async function rateApp(): Promise<void> {
  await save({ ...(await read()), done: true });
  useAppRated.setState({ rated: true });
  await Linking.openURL(Platform.OS === 'ios' ? APP_STORE_REVIEW_URL : PLAY_STORE_URL).catch(() => {});
}

/** For Home: counts the day, and puts the question up when it is time. `blocked` while Home is showing something else. */
export function useAppRatingPrompt(blocked: boolean) {
  useFocusEffect(
    useCallback(() => {
      if (Platform.OS !== 'android' || blocked) return;
      let left = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      void (async () => {
        const state = withRatingDay(await read(), indiaDay());
        await save(state);
        if (left || !shouldAskForRating(state, Date.now())) return;
        timer = setTimeout(() => {
          // Never on top of another card. The next visit to Home tries again.
          if (useLevelUp.getState().card || usePushPromptStore.getState().moment || usePopupBusy.getState().open > 0 || useAppCards.getState().card) return;
          void save({ ...state, asked: state.asked + 1, lastAskedAt: Date.now() });
          useAppRated.setState({ asking: true });
        }, SETTLE_MS);
      })();
      return () => {
        left = true;
        clearTimeout(timer);
      };
    }, [blocked]),
  );
}
