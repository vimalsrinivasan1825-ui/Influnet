/**
 * Which new features this phone has opened. Kept on the phone only, per account, and
 * sent with the question for the next card (lib/app-cards.ts), so a feature somebody
 * has already looked at is never shown to them as new.
 *
 * A new one is a key here, `useFeatureSeen(key)` in its screen, and a row in
 * `app_cards` whose `need` is `new_<key>` (migration 259).
 */
import { useEffect } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSession } from './session';

export type Feature = 'designs' | 'links' | 'outside' | 'search';

const keyFor = (userId: string) => `influnet.features-seen.v1.${userId}`;

export async function featuresSeen(userId: string): Promise<string[]> {
  try {
    const list = JSON.parse((await AsyncStorage.getItem(keyFor(userId))) ?? '[]');
    return Array.isArray(list) ? list.filter((k): k is string => typeof k === 'string') : [];
  } catch {
    return [];
  }
}

let writing: Promise<void> = Promise.resolve();
function markSeen(userId: string, feature: Feature) {
  // One at a time, so two screens opened together do not write over each other.
  writing = writing.then(async () => {
    const seen = await featuresSeen(userId);
    if (!seen.includes(feature)) await AsyncStorage.setItem(keyFor(userId), JSON.stringify([...seen, feature]));
  }).catch(() => {});
}

/** Call in the feature's own screen. */
export function useFeatureSeen(feature: Feature) {
  const userId = useSession((s) => s.session?.user.id);
  useEffect(() => { if (userId) markSeen(userId, feature); }, [userId, feature]);
}
