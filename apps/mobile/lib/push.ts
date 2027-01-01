/**
 * Expo push notifications.
 *
 * Without this the app is read-mostly in a very specific way: notifyUser()
 * (apps/web/src/lib/notify.ts) already computes exactly who needs to hear
 * about what — a stage advanced, terms were proposed, an advance payment
 * landed — and used to only ever write a row nobody sees until they happen to
 * reopen the app. This registers the device so the same call also reaches the
 * lock screen, and routes a tap on it to the same in-app screen a
 * notification row already resolves to (see notification-link.ts).
 *
 * Push needs a development build or a standalone/TestFlight build — Expo Go
 * (SDK 53+) can no longer receive remote pushes, only local ones — so
 * registration quietly no-ops there instead of throwing.
 */
import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import type { ImperativeRouter } from 'expo-router';
import { listAccounts } from './accounts';
import { checkAnnouncements } from './announcement-check';
import { endpoints } from './api';
import { appVersion } from './build-info';
import { toMobileHref } from './notification-link';
import { useNotificationToast } from './notification-toast';
import { askForStoreUpdate } from './store-update';
import { supabase } from './supabase';

// Foreground behaviour: still show something (banner + sound) rather than the
// default of swallowing it silently just because the app happens to be open.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

/** An iPhone that takes our notifications without a sound or a banner (`askQuietly`). */
const isQuiet = (p: Notifications.NotificationPermissionsStatus) =>
  p.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL;

/** Is this phone allowing notifications? With `prompt`, asks if it has not been asked. */
async function permitted(prompt: boolean): Promise<false | 'loud' | 'quiet'> {
  if (Platform.OS === 'android') {
    // MAX, not DEFAULT. Android only shows a heads-up banner for HIGH and
    // above; at DEFAULT a new message lands silently in the shade, which for a
    // chat notification reads as nothing having happened at all.
    await Notifications.setNotificationChannelAsync('default', {
      name: 'Messages and updates',
      importance: Notifications.AndroidImportance.MAX,
      sound: 'default',
      vibrationPattern: [0, 250, 250, 250],
    });
  }

  const existing = await Notifications.getPermissionsAsync();
  let status = existing.status;
  if (status !== 'granted') {
    // The OS shows its permission prompt ONCE; a "Don't allow" given without
    // context is permanent. So nothing asks here on app open: only the
    // explanation in components/push-prompt.tsx, the sign-up step
    // (components/notify-step.tsx) or the Settings switch passes `prompt: true`. Everyone who
    // already granted it, and every Android below 13, still registers silently.
    if (!prompt) return isQuiet(existing) ? 'quiet' : false;
    const requested = await Notifications.requestPermissionsAsync();
    if (isQuiet(requested)) return 'quiet';
    status = requested.status;
  }
  if (status !== 'granted') {
    console.warn(`[push] notification permission not granted (status: ${status})`);
    return false;
  }
  return 'loud';
}

/** The phone's own question, before there is an account to register it for (sign-up). */
export const askPushPermission = async () => (await permitted(true)) === 'loud';

/**
 * After "Not now" on an iPhone: our notifications go straight to its list, silently.
 * The phone shows no question; the person keeps them or turns them off from the first
 * one, and the app still asks for the normal kind at the next opening. Only while the
 * `quiet_push` switch is on, and never after a "Don't allow".
 */
export async function askQuietly(): Promise<boolean> {
  try {
    if (Platform.OS !== 'ios' || !Device.isDevice || (await getPushOsStatus()) !== 'undetermined') return false;
    if (isQuiet(await Notifications.getPermissionsAsync())) return true;
    const config = await endpoints.getAuthConfig<{ quietPush?: boolean }>();
    if (!config.ok || config.data?.quietPush !== true) return false;
    return isQuiet(
      await Notifications.requestPermissionsAsync({ ios: { allowAlert: true, allowBadge: true, allowSound: true, allowProvisional: true } }),
    );
  } catch {
    return false;
  }
}

async function getExpoPushToken(prompt: boolean): Promise<{ token: string; quiet: boolean } | null> {
  // Simulators/emulators have no push service to register with.
  if (!Device.isDevice) {
    console.warn('[push] not a physical device — push tokens are unavailable here');
    return null;
  }
  const allowed = await permitted(prompt);
  if (!allowed) return null;

  const projectId: string | undefined =
    Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
  if (!projectId) {
    console.warn('[push] no EAS projectId configured — cannot request a push token');
    return null;
  }

  try {
    const { data } = await Notifications.getExpoPushTokenAsync({ projectId });
    return { token: data, quiet: allowed === 'quiet' };
  } catch (err) {
    /**
     * The three ways this realistically fails, all silent until now:
     *   - Expo Go on SDK 53+, which can no longer receive remote pushes;
     *   - an Android build with no FCM credentials (no google-services.json /
     *     no `expo.android.googleServicesFile`), so there is no FCM sender to
     *     register with;
     *   - iOS without an APNs key on the build.
     * Each leaves expo_push_token NULL server-side, and the only visible
     * symptom is "pushes don't arrive" — so name it loudly here.
     */
    console.warn('[push] could not get an Expo push token:', err);
    return null;
  }
}

/** The same, kept over a restart, to say so when notifications are turned off later. */
const LAST_TOKEN = 'push-token';
/** The token this install last registered, so sign-out can switch off only this device. */
let registeredToken: string | null = null;
/** It was registered as a quiet one, so a later yes has to be told to the server. */
let registeredQuiet = false;

function deviceMeta() {
  return {
    platform: Platform.OS === 'ios' || Platform.OS === 'android' ? Platform.OS : undefined,
    appVersion: appVersion() ?? undefined,
    osVersion: Device.osVersion ?? undefined,
  } as const;
}

const signedInUser = async () => (await supabase.auth.getSession()).data.session?.user.id ?? null;
/**
 * The other accounts signed in on this phone. The server keeps sending theirs here too,
 * with the account's name in front; signing one out stops them for that one. Each account
 * joins the first time it is opened.
 */
const otherAccounts = async (userId: string | null) => (await listAccounts()).accounts.map((a) => a.userId).filter((id) => id !== userId);

/** This install has told the server where to reach it, with nothing better left to say. */
export const pushRegistered = () => registeredToken !== null && !registeredQuiet;

/**
 * Registers this device's token with the server. Safe to call repeatedly — e.g.
 * on every app open, where it is SILENT: it registers only if permission was
 * already granted and never shows the OS prompt. Pass `{ prompt: true }` only
 * from a screen the person chose to turn notifications on from.
 */
export async function syncPushToken(opts: { prompt?: boolean } = {}): Promise<void> {
  const userId = await signedInUser();
  const found = await getExpoPushToken(opts.prompt === true);
  if (!found) return tellTurnedOff(userId);
  const { token, quiet } = found;

  // The result was previously discarded, which hid the case where the column
  // is missing server-side — the app looked registered while the server had
  // nothing to push to.
  const res = await endpoints.registerPushToken<{ ok?: boolean; reason?: string }>(token, {
    ...deviceMeta(),
    permission: 'granted',
    quiet,
    keep: await otherAccounts(userId),
  });
  if (!res.ok || res.data?.ok !== true) {
    console.warn('[push] server did not store the push token:', res.data?.reason ?? res.error);
    return;
  }
  registeredToken = token;
  registeredQuiet = quiet;
  void AsyncStorage.setItem(LAST_TOKEN, token).catch(() => {});
  console.log('[push] registered device token with the server');
}

/** They turned notifications off in the phone's Settings: stop counting this phone as one we can reach. */
async function tellTurnedOff(userId: string | null): Promise<void> {
  if ((await getPushOsStatus()) !== 'denied') return;
  const token = await AsyncStorage.getItem(LAST_TOKEN).catch(() => null);
  if (!token) return;
  const res = await endpoints.registerPushToken<{ ok?: boolean }>(token, { ...deviceMeta(), permission: 'denied', keep: await otherAccounts(userId) });
  if (!res.ok || res.data?.ok !== true) return;
  registeredToken = null;
  await AsyncStorage.removeItem(LAST_TOKEN).catch(() => {});
}

/**
 * Switches off THIS device server-side on sign-out, so a shared or reset
 * device stops receiving the previous account's pushes — without silencing the
 * same account's other phones (migration 156).
 *
 * Awaitable on purpose. Fired and forgotten, this request raced
 * supabase.auth.signOut() and usually reached the network *after* the token was
 * gone — so it neither cleared anything server-side nor authenticated, and the
 * resulting 401 was one of the strays that kept re-triggering sign-out.
 */
export async function clearPushToken(): Promise<void> {
  await endpoints.registerPushToken(null, registeredToken ? { deviceToken: registeredToken } : undefined);
  registeredToken = null;
  await AsyncStorage.removeItem(LAST_TOKEN).catch(() => {});
}

/**
 * Wires tapping a push notification to the same in-app route a notification
 * row already resolves to. Call once from the root layout with the router
 * from useRouter().
 *
 * `ready` gates the cold-start case: index.tsx's auth redirect hasn't run yet
 * while the stored session is still being read, and pushing a route before it
 * settles would race the initial `<Redirect>`. The warm-start listener isn't
 * gated — the app is already past that point by the time it can fire.
 *
 * `toAccount` opens the account a notification belongs to, when it is another one signed in
 * here. False: that account is gone from this phone, so its screen is not opened.
 */
export function usePushNotificationRouting(router: ImperativeRouter, ready: boolean, toAccount: (userId: string) => Promise<boolean>) {
  const routerRef = useRef(router);
  routerRef.current = router;
  const toAccountRef = useRef(toAccount);
  toAccountRef.current = toAccount;

  useEffect(() => {
    if (!ready) return;

    const handle = async (response: Notifications.NotificationResponse | null) => {
      const data = response?.notification.request.content.data as
        | { account?: unknown; link?: unknown; delivery_id?: unknown; nudge_id?: unknown }
        | undefined;
      // First: what follows is asked and answered as that account.
      if (typeof data?.account === 'string' && !(await toAccountRef.current(data.account))) return;
      // Broadcast opens are reported back so the admin can see whether anyone
      // actually tapped (migration 157). Best-effort, never blocks navigation.
      const deliveryId = Number(data?.delivery_id);
      if (Number.isFinite(deliveryId) && deliveryId > 0) {
        void endpoints.markNotificationOpened(deliveryId).catch(() => {});
        // Its card opens inside the app too, over the screen it leads to.
        checkAnnouncements();
        // On an iPhone that is behind, "update Influnet" leads to its card.
        askForStoreUpdate();
      }
      // The same for a daily reminder (migration 224).
      const nudgeId = Number(data?.nudge_id);
      if (Number.isFinite(nudgeId) && nudgeId > 0) void endpoints.markNudgeOpened(nudgeId).catch(() => {});
      const link = data?.link;
      if (typeof link === 'string') useNotificationToast.getState().answered(link);
      const href = typeof link === 'string' ? toMobileHref(link) : null;
      if (href) routerRef.current.push(href);
    };

    // Cold start: the app was launched BY tapping a notification.
    void Notifications.getLastNotificationResponseAsync().then(handle);

    // Warm: the app was already running (foreground or background).
    const subscription = Notifications.addNotificationResponseReceivedListener((r) => void handle(r));
    return () => subscription.remove();
  }, [ready]);
}

/**
 * False when this phone's own settings keep our notifications silent. Android
 * lets each channel be muted, and an app cannot turn that back on; only the
 * person can. Silent mode and Do not disturb are not visible here.
 */
export async function pushSoundOn(): Promise<boolean> {
  try {
    if (Platform.OS === 'android') {
      const channel = await Notifications.getNotificationChannelAsync('default');
      return !channel || (!!channel.sound && channel.importance >= Notifications.AndroidImportance.DEFAULT);
    }
    return (await Notifications.getPermissionsAsync()).ios?.allowsSound !== false;
  } catch {
    return true;
  }
}

/** The OS-level state, reduced to what the app's rules and Settings row need. */
export async function getPushOsStatus(): Promise<'undetermined' | 'granted' | 'denied'> {
  try {
    const { status, canAskAgain } = await Notifications.getPermissionsAsync();
    // Android 13+ has no "undetermined": expo-notifications reports `denied` for
    // an install that was never asked, because areNotificationsEnabled() is false
    // until POST_NOTIFICATIONS is granted. Read as denied, the explanation never
    // showed on any modern Android phone (found on the first Play Store install,
    // 2026-10-15). What tells "never asked" from "said no" there is canAskAgain;
    // on iOS a real denial always comes back with canAskAgain false.
    // Before Android 13 there is no question to show: "denied" there means switched
    // off in the phone's Settings, whatever canAskAgain says.
    const canPrompt = Platform.OS !== 'android' || Number(Platform.Version) >= 33;
    if (status === 'denied' && canAskAgain && canPrompt) return 'undetermined';
    return status === 'granted' || status === 'denied' ? status : 'undetermined';
  } catch {
    return 'undetermined';
  }
}
