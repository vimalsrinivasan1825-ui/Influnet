/**
 * Asking for push notifications at a moment that earns it.
 *
 * Until now the OS prompt fired the instant a session existed, before the
 * person had seen why. iOS and Android show that prompt once; a reflexive
 * "Don't allow" is permanent. Now nothing asks on app open (see
 * lib/push.ts). Instead, after a first-hand meaningful action (a request sent,
 * received or accepted, a project started) call `maybeAskForPush(moment)`,
 * which shows components/push-prompt.tsx: a short explanation, then the OS
 * prompt only if the person says yes.
 *
 * Creators and brands are also asked while signing up (components/notify-step.tsx),
 * each time they open the app after that, and creators once they verify their
 * Instagram, until notifications are on: `due` says so, and PushAskHost in components/push-prompt.tsx shows it once no
 * other pop-up has the screen.
 *
 * The decision rules are pure and tested in packages/core/src/push-prompt.ts;
 * this file supplies the inputs (OS status, device, stored state) and the store
 * the prompt component reads. State is per account in AsyncStorage, for the same
 * reason as lib/use-first-milestone.ts: no migration needed, and the failure mode
 * (a second device asks once more) is the acceptable direction.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Device from 'expo-device';
import { Linking } from 'react-native';
import { create } from 'zustand';
import {
  afterPushDismissed,
  parsePushPromptState,
  pushAskOnOpening,
  shouldAskForPush,
  type PushAsk,
  type PushMoment,
} from '@influnet/core';
import { usePopupBusy } from './popup-busy';
import { useSession } from './session';
import { askQuietly, getPushOsStatus, syncPushToken } from './push';
import { notePushAnswer, placeOf } from './push-answers';

const KEY_PREFIX = 'push-prompt:';
/** Let the screen that triggered this settle (a `router.replace`, a toast) before covering it. */
const SETTLE_MS = 700;

interface PushPromptStore {
  moment: PushMoment | null;
  /** What the button does: the phone's own question, or its Settings. */
  how: PushAsk;
  /** They still have to be asked for this opening. */
  due: PushMoment | null;
  show: (moment: PushMoment, how?: PushAsk) => void;
  hide: () => void;
}

export const usePushPromptStore = create<PushPromptStore>((set) => ({
  moment: null,
  how: 'ask',
  due: 'opened',
  show: (moment, how = 'ask') => set({ moment, how, due: null }),
  hide: () => set({ moment: null }),
}));

usePushPromptStore.subscribe((s, was) => {
  if (!s.moment !== !was.moment) usePopupBusy.setState({ asking: !!s.moment });
});

// One prompt per app run: a second meaningful action in the same session must
// not ask again while the first is still on screen or was just answered.
let askedThisRun = false;

const userId = () => useSession.getState().session?.user.id ?? null;

/** Call after a meaningful action. Cheap and safe to call every time: it decides for itself. */
export async function maybeAskForPush(moment: PushMoment): Promise<void> {
  try {
    const uid = userId();
    if (!uid || askedThisRun) return;
    const [osStatus, raw] = await Promise.all([getPushOsStatus(), AsyncStorage.getItem(KEY_PREFIX + uid).catch(() => null)]);
    const ask = shouldAskForPush({
      osStatus,
      isPhysicalDevice: Device.isDevice,
      state: parsePushPromptState(raw),
      now: Date.now(),
    });
    if (!ask) return;
    askedThisRun = true;
    setTimeout(() => usePushPromptStore.getState().show(moment), SETTLE_MS);
  } catch {
    // A prompt that fails to appear must never break the action that triggered it.
  }
}

/** They answered on the sign-up step: the card does not ask again until the next opening. */
let signupAnswer = false;
export function answeredInSignup() {
  signupAnswer = true;
  askedThisRun = true;
}
/** Somebody is signed in: ask them for this opening, unless signing up just did. */
export function askOnOpening(signedIn: boolean) {
  if (signedIn && signupAnswer) {
    signupAnswer = false;
    return usePushPromptStore.setState({ due: null });
  }
  askForPushSoon('opened');
}

/** Ask at the next quiet moment on a tab, whatever they answered before. */
export const askForPushSoon = (moment: PushMoment) => usePushPromptStore.setState({ due: moment });

/** Puts the card up if notifications are off on this phone. `still` is false when the moment has passed. */
export async function askIfPushOff(still: () => boolean): Promise<void> {
  const { due } = usePushPromptStore.getState();
  if (!due) return;
  const how = pushAskOnOpening({ osStatus: await getPushOsStatus(), isPhysicalDevice: Device.isDevice });
  if (!still() || usePushPromptStore.getState().due !== due) return;
  if (!how) return usePushPromptStore.setState({ due: null });
  askedThisRun = true;
  usePushPromptStore.getState().show(due, how);
}

/** The button: the OS prompt now, then register this device. Or the phone's Settings, after a no. */
export async function acceptPushPrompt(): Promise<void> {
  const { how, moment } = usePushPromptStore.getState();
  usePushPromptStore.getState().hide();
  // Coming back with them on registers this phone (PushAskHost).
  if (how === 'settings') {
    if (moment) notePushAnswer(placeOf(moment), 'settings');
    return void Linking.openSettings().catch(() => {});
  }
  await syncPushToken({ prompt: true });
  if (moment) notePushAnswer(placeOf(moment), (await getPushOsStatus()) === 'granted' ? 'allowed' : 'refused');
}

/** "Not now": remember it so we do not nag. */
export async function dismissPushPrompt(): Promise<void> {
  const { moment } = usePushPromptStore.getState();
  usePushPromptStore.getState().hide();
  if (moment) notePushAnswer(placeOf(moment), 'not_now');
  void askQuietly().then((on) => { if (on) void syncPushToken(); });
  // These come back at the next opening, so they are not counted.
  if (moment === 'opened' || moment === 'verified') return;
  const uid = userId();
  if (!uid) return;
  const raw = await AsyncStorage.getItem(KEY_PREFIX + uid).catch(() => null);
  await AsyncStorage.setItem(KEY_PREFIX + uid, JSON.stringify(afterPushDismissed(parsePushPromptState(raw), Date.now()))).catch(() => {});
}
