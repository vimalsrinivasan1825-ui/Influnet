/**
 * Wraps the static app.json to make one field build-profile aware: the
 * `aps-environment` iOS entitlement the expo-notifications plugin writes.
 *
 * Apple requires this to match how the app was signed —
 *   'development' for Xcode / dev-client builds (a debuggable binary),
 *   'production'  for anything ad-hoc, TestFlight, or App Store.
 * A static app.json can only ever emit one value for every profile. Left
 * unset, the plugin defaults to 'development' for every build including
 * `production`; inspecting the App Store build that actually shipped (build
 * bb884df8) showed the entitlement missing entirely — EAS's credential sync
 * had no Push Notifications capability enabled on the App ID to attach it to,
 * so it was dropped rather than failing the build. That capability still has
 * to be turned on for com.influnet.app (EAS does this itself on the next
 * `eas build` once it has an App Store Connect API key, or it's a manual step
 * at developer.apple.com → Certificates, Identifiers & Profiles).
 *
 * EAS Build sets EAS_BUILD_PROFILE to the profile name being built
 * (development/preview/preview-device/production — see eas.json). Local
 * `expo start` never sets it, but that path never signs a native binary, so
 * the entitlement value there is moot.
 */
const config = require('./app.json');

/**
 * The website's phone view (scripts/build-web-app.mjs): the same screens,
 * exported for the browser and served by apps/web at /m. app.json has to list
 * "web" for Expo to export it, so every other build and update takes it out
 * again and never sees a third platform.
 */
if (process.env.INFLUNET_WEB_APP === '1') {
  config.expo.platforms = ['web'];
  config.expo.web = { ...config.expo.web, bundler: 'metro', output: 'single' };
  config.expo.experiments = { ...config.expo.experiments, baseUrl: '/m' };
} else {
  config.expo.platforms = ['ios', 'android'];
}

const profile = process.env.EAS_BUILD_PROFILE;
const isDevClientBuild = profile === 'development';

config.expo.plugins = config.expo.plugins.map((plugin) => {
  if (Array.isArray(plugin) && plugin[0] === 'expo-notifications') {
    return [plugin[0], { ...plugin[1], mode: isDevClientBuild ? 'development' : 'production' }];
  }
  return plugin;
});

/**
 * App identity per build profile, so development/staging/production installs
 * sit side by side on one phone as separate apps instead of each install
 * overwriting the last — iOS/Android tell apps apart by bundle ID alone, so
 * the same ID is "the same app" regardless of which OTA channel it updates
 * from. `production` (and local `expo start`, which never sets
 * EAS_BUILD_PROFILE) fall through to app.json's own identity untouched.
 */
const IDENTITY_BY_PROFILE = {
  development: {
    name: 'Influnet Dev',
    bundleIdentifier: 'com.influnet.app.dev',
    package: 'com.influnet.app.dev',
  },
  // Named "Preview", NOT "Staging". This profile publishes to the `preview`
  // channel and points at the DEV backend and the DEV database (see eas.json) —
  // calling it Staging made the home-screen icon claim the opposite of what the
  // app actually talks to, and cost real time diagnosing a login failure where
  // "the staging app is using the dev database" sounded like the bug rather
  // than the correct behaviour.
  //
  // The bundle IDs deliberately still say `.staging`. iOS and Android identify
  // an app by bundle ID alone, so changing it would install a SECOND app beside
  // the one already on people's phones and strand their session and push token
  // in the old one. The display name is cosmetic and safe to correct; the
  // identifier is not. Rename it only alongside a deliberate reinstall.
  preview: {
    name: 'Influnet Preview',
    bundleIdentifier: 'com.influnet.app.staging',
    package: 'com.influnet.app.staging',
  },
  // Diagnostic Android build: identical to preview, but debuggable so a frozen
  // restart can be inspected from a computer (see ANDROID_DIAG below).
  'preview-diag': {
    name: 'Influnet Preview',
    bundleIdentifier: 'com.influnet.app.staging',
    package: 'com.influnet.app.staging',
  },
  'preview-device': {
    name: 'Influnet Preview',
    bundleIdentifier: 'com.influnet.app.staging',
    package: 'com.influnet.app.staging',
  },
};

/**
 * The Facebook SDK is linked into every iOS build, with or without the Meta app
 * ID below, so its version is pinned for every profile.
 */
config.expo.plugins.push('./plugins/with-facebook-ios-sdk');

/**
 * Meta (Facebook) SDK — install attribution + App Events for Meta Ads Manager.
 *
 * Added only when BOTH values are set (the `production` profile sets them in
 * eas.json), so local `expo start`, dev-client and preview builds are
 * untouched and nothing fails for want of a Meta app. The plugin writes the App
 * ID / Client Token into Info.plist and AndroidManifest at prebuild.
 *
 * iOS 14+ tracking: from 1.0.2 the app asks for App Tracking Transparency
 * consent (expo-tracking-transparency) and only then tells Meta tracking is
 * allowed (lib/meta.ts). Declined = nothing is collected, as before. Meta asked
 * for this on 2026-12 ("Turn on AdvertiserTrackingEnabled") because without it
 * iOS 14+ app events are not counted. NSPrivacyTracking is true in app.json and
 * App Store Connect's App Privacy answers must say data is used to track.
 */
const metaAppId = process.env.FACEBOOK_APP_ID;
const metaClientToken = process.env.FACEBOOK_CLIENT_TOKEN;
if (metaAppId && metaClientToken) {
  // SDK 19 started sending screen titles, links and screen layouts to Meta by
  // itself. We only share the few events in lib/meta.ts, so both are off.
  config.expo.ios.infoPlist = {
    ...config.expo.ios.infoPlist,
    FBSDKAutoLogMetaDataEnabled: false,
    FBSDKAutoLogProductImprovementEnabled: false,
  };
  config.expo.plugins.push([
    'react-native-fbsdk-next',
    {
      appID: metaAppId,
      clientToken: metaClientToken,
      displayName: 'Influnet',
      scheme: `fb${metaAppId}`,
      isAutoInitEnabled: true,
      autoLogAppEventsEnabled: true,
      // Both are inert until the user taps Allow on the iOS tracking prompt:
      // lib/meta.ts only calls setAdvertiserTrackingEnabled(true) after consent.
      // The prompt text itself comes from the expo-tracking-transparency plugin
      // in app.json, so this plugin must not write a second copy of the key.
      advertiserIDCollectionEnabled: true,
      iosUserTrackingPermission: false,
    },
  ]);
}

const identity = IDENTITY_BY_PROFILE[profile];
if (identity) {
  config.expo.name = identity.name;
  config.expo.ios.bundleIdentifier = identity.bundleIdentifier;
  config.expo.android.package = identity.package;
}

/**
 * Diagnostic only (profile `preview-diag`): marks the Android app debuggable so
 * `debuggerd` / `run-as` can read thread stacks while an update restart is frozen.
 * Never set for store or normal preview builds.
 */
if (process.env.ANDROID_DIAG === '1') {
  const { withAndroidManifest } = require('@expo/config-plugins');
  config.expo.plugins.push([
    (c) =>
      withAndroidManifest(c, (m) => {
        // Lint refuses a hardcoded debuggable flag in a release build unless told it is intended.
        m.modResults.manifest.$['xmlns:tools'] = 'http://schemas.android.com/tools';
        m.modResults.manifest.application[0].$['android:debuggable'] = 'true';
        m.modResults.manifest.application[0].$['tools:ignore'] = 'HardcodedDebugMode';
        return m;
      }),
  ]);
}

module.exports = config;
