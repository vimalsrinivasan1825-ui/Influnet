/**
 * Meta (Facebook) App Events — install attribution and conversion events for
 * Meta Ads Manager → App Promotion.
 *
 * ONE HARD RULE: this file must be safe to run in a binary that does NOT
 * contain the native Meta SDK. `react-native-fbsdk-next` is a native module, so
 * it only exists in builds made after it was added. The app is already live,
 * and OTA updates (runtimeVersion = appVersion) reach every 1.0.0 install,
 * including the ones without it. So the native half is looked up BEFORE the
 * package is `require`d, and every call is wrapped: on an old binary, or in
 * dev / Expo Go, everything here quietly does nothing.
 *
 * try/catch around the `require` is not enough. Once the entry bundle has run,
 * Metro reports a module that throws while loading through
 * ErrorUtils.reportFatalError, which closes a release app before our catch.
 *
 * Install, app-open and session events are logged by the SDK itself once it is
 * initialised (autoLogAppEventsEnabled in app.config.js). This file only adds
 * the few conversion events that matter to an ad campaign.
 *
 * Privacy: only an allow-list of non-identifying params is ever forwarded. No
 * email, phone, name, user id or free text goes to Meta.
 */
import { requireOptionalNativeModule } from 'expo';
import * as Updates from 'expo-updates';
import { AppState, NativeModules, Platform } from 'react-native';
import type { AnalyticsEvent, AnalyticsProps } from './analytics';

type FbSdk = {
  Settings: {
    initializeSDK: () => void;
    setAdvertiserTrackingEnabled?: (enabled: boolean) => Promise<boolean> | void;
    setAdvertiserIDCollectionEnabled?: (enabled: boolean) => void;
  };
  AppEventsLogger: {
    logEvent: (name: string, params?: Record<string, string | number>) => void;
  };
};

let sdk: FbSdk | null = null;
let started = false;

/**
 * Is there a Meta SDK here that is safe to touch?
 *
 * Containing it is not enough. Only the `production` build profile carries the
 * Meta app ID (app.config.js). Without the ID, Android throws the moment
 * NativeModules.FBAppEventsLogger is READ, and React Native then waits forever
 * for that half-created module when the app restarts. Reading it here
 * unguarded made every dev update fail to start on 2026-12-23, and the phone
 * went back to the design built into the binary.
 *
 * So the channel is checked first, and anything that still throws means "no".
 */
function hasFbSdk(): boolean {
  if (Updates.channel !== 'production') return false;
  try {
    return Boolean(NativeModules.FBAccessToken && NativeModules.FBSettings && NativeModules.FBAppEventsLogger);
  } catch {
    return false;
  }
}
const HAS_FB_SDK = hasFbSdk();
const HAS_TRACKING = requireOptionalNativeModule('ExpoTrackingTransparency') != null;

function load(): FbSdk | null {
  if (sdk) return sdk;
  if (!HAS_FB_SDK) return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('react-native-fbsdk-next') as FbSdk;
    if (mod?.Settings && mod?.AppEventsLogger) sdk = mod;
  } catch {
    sdk = null;
  }
  return sdk;
}

/** Start the SDK. Safe to call more than once; never throws. */
export function initMeta(): void {
  if (started) return;
  started = true;
  try {
    load()?.Settings.initializeSDK();
  } catch {
    sdk = null;
  }
}

/**
 * iOS 14+ App Tracking Transparency. Meta only counts iOS app events once the
 * user has allowed tracking, so we ask once (iOS remembers the answer and never
 * shows the prompt twice) and pass the answer to the Meta SDK. Declined or
 * unavailable means tracking stays off, exactly as before this existed.
 *
 * The prompt only appears while the app is active, so it waits for that, then a
 * beat so it does not land on top of the splash screen. Old binaries without
 * the native module return at once.
 */
export function requestTrackingConsent(): void {
  if (Platform.OS !== 'ios' || !HAS_TRACKING) return;
  const run = async () => {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const att = require('expo-tracking-transparency') as {
        requestTrackingPermissionsAsync: () => Promise<{ status: string }>;
      };
      const { status } = await att.requestTrackingPermissionsAsync();
      const granted = status === 'granted';
      const s = load();
      if (!s) return;
      s.Settings.setAdvertiserIDCollectionEnabled?.(granted);
      await s.Settings.setAdvertiserTrackingEnabled?.(granted);
    } catch {
      // The prompt failed: leave tracking off.
    }
  };
  const go = () => setTimeout(run, 1500);
  if (AppState.currentState === 'active') {
    go();
    return;
  }
  const sub = AppState.addEventListener('change', (st) => {
    if (st === 'active') {
      sub.remove();
      go();
    }
  });
}

/** Params we are willing to send, per Meta's own parameter names. */
const ALLOWED_PARAMS = new Set(['role', 'method']);

/**
 * Our event → Meta event. Anything not listed is NOT sent: screen views and
 * the rest of the funnel stay in PostHog only.
 */
const EVENT_MAP: Partial<Record<AnalyticsEvent, string>> = {
  signup_completed: 'fb_mobile_complete_registration',
  profile_completed: 'profile_completed',
  verification_granted: 'verification_granted',
  collab_request_sent: 'collab_request_sent',
  deal_agreed: 'deal_agreed',
  project_created: 'project_created',
  project_completed: 'project_completed',
};

export function forwardToMeta(event: AnalyticsEvent, props?: AnalyticsProps): void {
  const name = EVENT_MAP[event];
  if (!name) return;
  try {
    const s = load();
    if (!s) return;

    const params: Record<string, string | number> = {};
    for (const [k, v] of Object.entries(props ?? {})) {
      if (!ALLOWED_PARAMS.has(k)) continue;
      if (typeof v === 'string' || typeof v === 'number') params[k] = v;
    }
    // Meta's standard registration event names its method parameter.
    if (name === 'fb_mobile_complete_registration') {
      params.fb_registration_method = String(params.method ?? 'email');
      delete params.method;
    }
    s.AppEventsLogger.logEvent(name, params);
  } catch {
    // Analytics must never be the reason the app misbehaves.
  }
}
