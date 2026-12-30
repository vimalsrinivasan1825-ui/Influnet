/** The line a creator chose for their Instagram bio, kept on this phone. */
import { useCallback, useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

const dueKey = (userId: string) => `influnet.bio-line.v1.${userId}`;
const textKey = (userId: string) => `influnet.bio-line.text.v1.${userId}`;
const WEEK = 7 * 24 * 60 * 60 * 1000;

/** What Instagram allows in a bio. */
export const BIO_MAX = 150;

/** Is the card due on this phone? False until storage has answered. */
export function useBioLineDue(userId: string | null | undefined, missing: boolean) {
  const [due, setDue] = useState(false);
  useEffect(() => {
    let live = true;
    setDue(false);
    if (!userId || !missing) return;
    void AsyncStorage.getItem(dueKey(userId))
      .catch(() => null)
      .then((at) => live && setDue(Date.now() - Number(at ?? 0) > WEEK));
    return () => {
      live = false;
    };
  }, [userId, missing]);
  return due;
}

/** Copied or closed: it stays away for a week. */
export const snoozeBioLine = (userId: string) => void AsyncStorage.setItem(dueKey(userId), String(Date.now())).catch(() => {});

/** Their own words, or null while they use one of ours. */
export function useOwnBioLine(userId: string | null | undefined) {
  const [own, setOwn] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    if (userId) void AsyncStorage.getItem(textKey(userId)).catch(() => null).then((v) => live && v && setOwn(v));
    return () => {
      live = false;
    };
  }, [userId]);
  const save = useCallback(
    (text: string | null) => {
      if (!userId) return;
      void (text ? AsyncStorage.setItem(textKey(userId), text) : AsyncStorage.removeItem(textKey(userId))).catch(() => {});
    },
    [userId],
  );
  return { own, save };
}
