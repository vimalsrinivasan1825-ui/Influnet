/**
 * Asking for a store rating. The rules are in packages/core/src/app-rating.ts;
 * this keeps the count on the phone and opens the right store.
 *
 * ANDROID ONLY for the pop-up. Apple's rule 5.6.1 allows only its own rating
 * pop-up, which needs `expo-store-review` in a new build. Until then an iPhone
 * gets the "Rate Influnet" row in Settings, which Apple does allow.
 */
import { useCallback, useState } from 'react';
import { Linking, Platform } from 'react-native';
import { useFocusEffect } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  APP_STORE_REVIEW_URL,
  PLAY_STORE_URL,
  parseAppRatingState,
  shouldAskForRating,
  withRatingDay,
  type AppRatingState,
} from '@influnet/core';
import { indiaDay, useLevelUp } from './level-up';
import { usePushPromptStore } from './push-prompt';

const KEY = 'app-rating';
/** Long enough on Home for the daily card and any news to have shown first. */
const SETTLE_MS = 12_000;

const read = async () => parseAppRatingState(await AsyncStorage.getItem(KEY).catch(() => null));
const save = (s: AppRatingState) => AsyncStorage.setItem(KEY, JSON.stringify(s)).catch(() => {});

/** Open the store's rating page and never ask this phone again. */
export async function rateApp(): Promise<void> {
  await save({ ...(await read()), done: true });
  await Linking.openURL(Platform.OS === 'ios' ? APP_STORE_REVIEW_URL : PLAY_STORE_URL).catch(() => {});
}

/** For Home: counts the day, and says when to show the question. `blocked` while Home is showing something else. */
export function useAppRatingPrompt(blocked: boolean) {
  const [visible, setVisible] = useState(false);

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
          if (useLevelUp.getState().card || usePushPromptStore.getState().moment) return;
          void save({ ...state, asked: state.asked + 1, lastAskedAt: Date.now() });
          setVisible(true);
        }, SETTLE_MS);
      })();
      return () => {
        left = true;
        clearTimeout(timer);
      };
    }, [blocked]),
  );

  return { visible, close: () => setVisible(false) };
}
