/**
 * OTA update lifecycle, surfaced to the user instead of applied invisibly. Test
 * builds only: the live app updates quietly (lib/quiet-update.ts).
 *
 * expo-updates' default behaviour is silent: it checks and downloads in the
 * background on cold start, and the new code only takes effect on the NEXT
 * cold start — with no UI at any point. A tester sitting on a stale build has
 * no way to know one exists, which is exactly how "this doesn't work" reports
 * kept turning out to be an update nobody knew to apply.
 *
 * State machine: idle -> available -> downloading -> ready -> restarting -> (reload).
 * `stuck` is a restart that failed or never happened.
 * `ready` escalates to a mandatory restart after a grace period so an update
 * does not sit downloaded-but-unapplied indefinitely.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import * as Updates from 'expo-updates';
import { logger } from './logger';

export type AppUpdateState = 'idle' | 'available' | 'downloading' | 'ready' | 'restarting' | 'stuck' | 'error';

/** How long a downloaded-but-unapplied update is allowed to sit before the
 *  banner escalates to a full-screen, undismissable restart prompt. */
const FORCE_RESTART_AFTER_MS = 2 * 60_000;

/** Long enough for the "Restarting" card to be on screen before the reload. */
const RELOAD_DELAY_MS = 250;
/** Still running this long after asking for a reload: it is not coming. */
const STUCK_AFTER_MS = 10_000;

/** Restart into the downloaded update. `stuck` runs if the restart fails or never comes. */
export function reloadIntoUpdate(stuck: () => void): () => void {
  // expo-updates covers the screen with a native overlay while it relaunches, and
  // removes it when the new bundle reports it has loaded. On some Android phones
  // that report never arrives and the overlay stayed up for minutes. Made fully
  // transparent with no spinner, a stuck overlay is invisible (and does not take
  // touches), so the app underneath is simply there.
  const reload = () =>
    void Updates.reloadAsync({
      reloadScreenOptions: { backgroundColor: '#00000000', fade: false, spinner: { enabled: false } },
    }).catch((err) => {
      logger.warn('[app-update] reload failed', { err });
      stuck();
    });
  const timers = [setTimeout(reload, RELOAD_DELAY_MS), setTimeout(stuck, STUCK_AFTER_MS)];
  return () => timers.forEach(clearTimeout);
}

export function useAppUpdate(enabled: boolean) {
  const [state, setState] = useState<AppUpdateState>('idle');
  const [forceRestart, setForceRestart] = useState(false);
  const forceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Guards the AppState listener from re-checking mid-flow (downloading, or
  // already sitting on a ready-to-apply update).
  const stateRef = useRef(state);
  stateRef.current = state;

  const download = useCallback(async () => {
    setState('downloading');
    try {
      const result = await Updates.fetchUpdateAsync();
      if (result.isNew) {
        setState('ready');
      } else {
        // Nothing actually new after all (e.g. two devices raced the same
        // check) — nothing to apply, quietly go back to idle.
        setState('idle');
      }
    } catch (err) {
      logger.warn('[app-update] download failed', { err });
      setState('error');
    }
  }, []);

  const check = useCallback(async () => {
    if (!enabled || !Updates.isEnabled) return;
    try {
      const result = await Updates.checkForUpdateAsync();
      // Show the "update available" card; the download starts when the user taps
      // Update. The card blocks the screen until the update is applied, so it
      // cannot be missed or forgotten.
      if (result.isAvailable && (stateRef.current === 'idle' || stateRef.current === 'error')) setState('available');
    } catch (err) {
      // A failed check is not an error state worth surfacing — it just means
      // try again next time (next cold start, or next foreground).
      logger.debug('[app-update] check failed', { err });
    }
  }, [enabled, download]);

  const stopTimers = useRef<() => void>(() => {});
  useEffect(() => () => stopTimers.current(), []);

  const restart = useCallback(() => {
    // The card changes first, the reload follows. One Android phone (a Xiaomi)
    // froze during the reload, and a frozen app can only show what is already on
    // screen, so the "close it yourself" advice has to be there beforehand.
    setState('restarting');
    stopTimers.current();
    stopTimers.current = reloadIntoUpdate(() => setState('stuck'));
  }, []);

  const dismiss = useCallback(() => {
    // Session-only — checkForUpdateAsync finds the same update again on the
    // next cold start, so declining once does not lose it.
    setState('idle');
  }, []);

  // Check once on mount, and again whenever the app returns to the
  // foreground — a tester who leaves the app backgrounded across a publish
  // should not have to force-quit it themselves to find out.
  useEffect(() => {
    if (!enabled) return;
    void check();
    const sub = AppState.addEventListener('change', (status: AppStateStatus) => {
      if (status === 'active' && (stateRef.current === 'idle' || stateRef.current === 'error')) void check();
    });
    return () => sub.remove();
  }, [enabled, check]);

  // Grace period: once downloaded, escalate to a mandatory prompt rather than
  // leaving a working fix sitting unapplied on the device indefinitely.
  useEffect(() => {
    if (state === 'ready') {
      forceTimer.current = setTimeout(() => setForceRestart(true), FORCE_RESTART_AFTER_MS);
    } else {
      setForceRestart(false);
    }
    return () => {
      if (forceTimer.current) clearTimeout(forceTimer.current);
    };
  }, [state]);

  return { state, forceRestart, download, restart, dismiss };
}
