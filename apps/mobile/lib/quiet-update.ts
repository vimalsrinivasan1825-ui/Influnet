/**
 * App updates in the live app: downloaded without a word, used on the next open.
 *
 * expo-updates already does this when the app is started from closed. A phone that
 * only ever puts the app in the background would never look again, so this also
 * looks on coming back. See lib/update-policy.ts for who is ever told.
 */
import { useEffect } from 'react';
import { AppState } from 'react-native';
import * as Updates from 'expo-updates';
import { LAST_COMMIT_TIME } from './build-info';
import { logger } from './logger';
import { reloadIntoUpdate } from './use-app-update';
import { isImportantUpdate } from './update-policy';
import { useUpdateStrip } from './update-strip';

/** Coming back to the app several times in a row is one look, not several. */
const LOOK_EVERY_MS = 10 * 60_000;

function restart() {
  useUpdateStrip.setState({ state: 'restarting' });
  reloadIntoUpdate(() => useUpdateStrip.setState({ state: 'stuck' }));
}

export function useQuietUpdate(enabled: boolean) {
  useEffect(() => {
    if (!enabled || !Updates.isEnabled) return;
    let lookedAt = 0;
    let have: string | undefined;
    let busy = false;

    const look = async () => {
      if (busy || Date.now() - lookedAt < LOOK_EVERY_MS) return;
      busy = true;
      try {
        const found = await Updates.checkForUpdateAsync();
        const id = found.manifest && 'id' in found.manifest ? found.manifest.id : undefined;
        if (found.isAvailable && (!id || id !== have)) {
          await Updates.fetchUpdateAsync();
          have = id;
          if (isImportantUpdate(found.manifest, LAST_COMMIT_TIME)) useUpdateStrip.setState({ state: 'ready', restart });
        }
        lookedAt = Date.now();
      } catch (err) {
        // Offline or a dropped download: the next return to the app looks again.
        logger.debug('[quiet-update] not this time', { err });
      } finally {
        busy = false;
      }
    };

    void look();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void look();
    });
    return () => sub.remove();
  }, [enabled]);
}
