/**
 * Meta (Facebook) App Events — install attribution and conversion events for
 * Meta Ads Manager → App Promotion.
 *
 * ONE HARD RULE: this file must be safe to run in a binary that does NOT
 * contain the native Meta SDK. `react-native-fbsdk-next` is a native module, so
 * it only exists in builds made after it was added. The app is already live,
 * and OTA updates (runtimeVersion = appVersion) reach every 1.0.0 install,
 * including the ones without it. So the module is `require`d inside try/catch
 * and every call is wrapped: on an old binary, or in dev / Expo Go, everything
 * here quietly does nothing instead of crashing at launch.
 *
 * Install, app-open and session events are logged by the SDK itself once it is
 * initialised (autoLogAppEventsEnabled in app.config.js). This file only adds
 * the few conversion events that matter to an ad campaign.
 *
 * Privacy: only an allow-list of non-identifying params is ever forwarded. No
 * email, phone, name, user id or free text goes to Meta.
 */
import type { AnalyticsEvent, AnalyticsProps } from './analytics';

type FbSdk = {
  Settings: { initializeSDK: () => void };
  AppEventsLogger: {
    logEvent: (name: string, params?: Record<string, string | number>) => void;
  };
};

let sdk: FbSdk | null = null;
let started = false;

function load(): FbSdk | null {
  if (sdk) return sdk;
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
