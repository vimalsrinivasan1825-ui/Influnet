/** Find creator's recent searches: on this phone, one list per account. */
import { useCallback, useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { addLookup, lookupHistoryKey, parseLookups, type LookupHistoryEntry } from '@influnet/core';

/** Saves run one after another: two at once would both read the old list, and the second would undo the first. */
let saving: Promise<void> = Promise.resolve();

export function useLookupHistory(accountId: string | null | undefined) {
  const [list, setList] = useState<LookupHistoryEntry[]>([]);

  useEffect(() => {
    let live = true;
    setList([]);
    if (accountId) {
      AsyncStorage.getItem(lookupHistoryKey(accountId))
        // Anything found before storage answered is newer than what it holds.
        .then((raw) => live && setList((now) => now.reduceRight(addLookup, parseLookups(raw))))
        .catch(() => {});
    }
    return () => {
      live = false;
    };
  }, [accountId]);

  const change = useCallback(
    (next: (list: LookupHistoryEntry[]) => LookupHistoryEntry[]) => {
      setList(next);
      if (!accountId) return;
      const key = lookupHistoryKey(accountId);
      saving = saving
        .then(async () => AsyncStorage.setItem(key, JSON.stringify(next(parseLookups(await AsyncStorage.getItem(key))))))
        .catch(() => {}); // Still in memory for this visit.
    },
    [accountId],
  );

  return {
    list,
    add: useCallback((e: LookupHistoryEntry) => change((l) => addLookup(l, e)), [change]),
    /** Newer details for someone already listed. Their place does not change. */
    fill: useCallback((e: LookupHistoryEntry) => change((l) => l.map((o) => (o.userId === e.userId ? e : o))), [change]),
    remove: useCallback((userId: string) => change((l) => l.filter((e) => e.userId !== userId)), [change]),
    clear: useCallback(() => change(() => []), [change]),
  };
}
