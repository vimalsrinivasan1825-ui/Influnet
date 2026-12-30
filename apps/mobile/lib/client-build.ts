import { Platform } from 'react-native';
import * as Device from 'expo-device';
import * as Updates from 'expo-updates';
import { appVersion, LAST_COMMIT_TIME, nativeBuildNumber } from './build-info';

/**
 * What this phone is running, sent with every request as `X-Influnet-Build` so
 * the admin can answer "which build is this person on?" without a screenshot of
 * Settings. The same facts Settings shows. No update id means the phone runs the
 * code that came with its store build. Nothing in a browser: a page has no build.
 */
export function clientBuildLabel(): string | undefined {
  if (Platform.OS === 'web') return undefined;
  const facts: Record<string, string | null | undefined> = {
    v: appVersion(),
    b: nativeBuildNumber(),
    os: Device.osVersion,
    u: Updates.isEmbeddedLaunch ? null : Updates.updateId,
    ut: Updates.isEmbeddedLaunch ? null : Updates.createdAt?.toISOString(),
    c: LAST_COMMIT_TIME,
  };
  return Object.entries(facts)
    .filter(([, value]) => value)
    .map(([key, value]) => `${key}=${encodeURIComponent(value as string)}`)
    .join('&');
}
