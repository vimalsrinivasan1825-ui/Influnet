/**
 * Builds the iOS app with a newer Facebook SDK than react-native-fbsdk-next asks for.
 *
 * react-native-fbsdk-next 13.4.3 (its latest) only allows 18.x, which resolved to
 * 18.1.1 in store build 15. Facebook fixed two bugs in 19.1.0 that matter to us:
 *   - since 18.1.0 the install event could carry an all-zeros advertiser id even
 *     after the user allowed tracking, because we start the SDK before the prompt;
 *   - 18.1.0 to 19.0.1 could fail to launch on iOS 17/18 after an App Store update.
 *
 * Two changes, both at prebuild:
 *   1. the version range in the package's podspec (in node_modules), and
 *   2. explicit pods in the Podfile, because 19.1.0 was not on CocoaPods trunk
 *      (which stops at 19.0.0, a version with both bugs) on 2026-12-27.
 *
 * The podspecs are pinned to the v19.1.0 commit, not the tag, and each one pins
 * the SHA-1 of the archive it downloads.
 *
 * Delete this file once react-native-fbsdk-next itself allows 19.1.0 or later.
 */
const fs = require('fs');
const path = require('path');
const { withDangerousMod, withPodfile } = require('@expo/config-plugins');

const VERSION = '19.1.0';
const COMMIT = '204602c3512e1e96876f955868010e598af542eb'; // tag v19.1.0
const PODS = [
  'FBSDKCoreKit_Basics',
  'FBAEMKit',
  'FBSDKCoreKit',
  'FBSDKLoginKit',
  'FBSDKShareKit',
  'FBSDKGamingServicesKit',
];
const ANCHOR = 'use_expo_modules!';
const MARKER = '# facebook-ios-sdk (plugins/with-facebook-ios-sdk.js)';

function pinPodspec(contents) {
  const pinned = `FBSDKVersion = "${VERSION}"`;
  if (contents.includes(pinned)) return contents;
  if (!contents.includes('FBSDKVersion = "18.0"')) {
    throw new Error(
      'with-facebook-ios-sdk: react-native-fbsdk-next no longer asks for Facebook SDK 18.0. ' +
        'Check which version it uses now; this plugin may not be needed any more.',
    );
  }
  return contents.replace('FBSDKVersion = "18.0"', pinned);
}

function addPods(contents) {
  if (contents.includes(MARKER)) return contents;
  if (!contents.includes(ANCHOR)) {
    throw new Error(`with-facebook-ios-sdk: "${ANCHOR}" not found in the Podfile.`);
  }
  const base = `https://raw.githubusercontent.com/meta/facebook-ios-sdk/${COMMIT}`;
  const lines = PODS.map((pod) => `  pod '${pod}', :podspec => '${base}/${pod}.podspec'`);
  return contents.replace(ANCHOR, [ANCHOR, '', `  ${MARKER}`, ...lines].join('\n'));
}

module.exports = function withFacebookIosSdk(config) {
  config = withDangerousMod(config, [
    'ios',
    (c) => {
      const pkg = require.resolve('react-native-fbsdk-next/package.json', {
        paths: [c.modRequest.projectRoot],
      });
      const podspec = path.join(path.dirname(pkg), 'react-native-fbsdk-next.podspec');
      fs.writeFileSync(podspec, pinPodspec(fs.readFileSync(podspec, 'utf8')));
      return c;
    },
  ]);
  return withPodfile(config, (c) => {
    c.modResults.contents = addPods(c.modResults.contents);
    return c;
  });
};
