/**
 * The creator whose page brought someone to the app, kept on the phone until there is
 * a business account to save it on (/api/brand-source, migration 306).
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';
import { creatorFromInstall, type BrandSource, type BrandSourceVia } from '@influnet/core';
import { endpoints } from '@/lib/api';

const KEY = 'influnet:brought-by';
const INSTALL_READ = 'influnet:install-read';
const KEEP_MS = 30 * 86_400_000;

interface Kept { username: string; via: BrandSourceVia; at: number }

export async function rememberCreator(username: string, via: BrandSourceVia): Promise<void> {
  await AsyncStorage.setItem(KEY, JSON.stringify({ username, via, at: Date.now() } satisfies Kept)).catch(() => {});
}

export async function keptCreator(): Promise<Kept | null> {
  try {
    const kept = JSON.parse((await AsyncStorage.getItem(KEY)) ?? 'null') as Kept | null;
    return kept?.username && Date.now() - kept.at < KEEP_MS ? kept : null;
  } catch {
    return null;
  }
}

let reading: Promise<void> | null = null;
/** Google Play says which link an install came from. Android only, once per install. */
export function readInstallOnce(): Promise<void> {
  reading ??= (async () => {
    if (Platform.OS !== 'android') return;
    try {
      if (await AsyncStorage.getItem(INSTALL_READ)) return;
      // Not expo-application's JS, which throws when the native part is missing (build-info.ts).
      const app = requireOptionalNativeModule<{ getInstallReferrerAsync?: () => Promise<string> }>('ExpoApplication');
      const found = creatorFromInstall(await app?.getInstallReferrerAsync?.());
      // A link opened since is newer than the install.
      if (found && !(await keptCreator())) await rememberCreator(found, 'install');
      await AsyncStorage.setItem(INSTALL_READ, '1');
    } catch {
      // Google Play did not answer. The app asks instead.
    }
  })();
  return reading;
}

/** What the server knows, after giving it what this phone kept. Business accounts only. */
export async function loadBrandSource() {
  await Promise.race([readInstallOnce(), new Promise((r) => setTimeout(r, 2000))]);
  const kept = await keptCreator();
  if (kept) {
    const saved = await endpoints.saveBrandSource<BrandSource>({ source: 'creator', via: kept.via, creator: kept.username });
    // Answered, even if that creator is gone. Offline: kept for next time.
    if (saved.ok) await AsyncStorage.removeItem(KEY).catch(() => {});
    if (saved.ok && saved.data?.creator) return saved;
  }
  return endpoints.getBrandSource<BrandSource>();
}

// ── The guide that opens by itself on a business's Home ─────────────────────
const GUIDE_EVERY_MS = 3 * 86_400_000;
const GUIDE_AT_MOST = 6;
const guideKey = (userId: string) => `influnet:brand-guide:${userId}`;
const guidePast = async (userId: string) => JSON.parse((await AsyncStorage.getItem(guideKey(userId))) ?? 'null') as { at: number; times: number } | null;

/** At the first opening and then every three days, six times at most. */
export async function guideDue(userId: string): Promise<boolean> {
  try {
    const past = await guidePast(userId);
    return !past || (past.times < GUIDE_AT_MOST && Date.now() - past.at >= GUIDE_EVERY_MS);
  } catch {
    return false; // Storage is blocked: it would open every time.
  }
}

export async function guideShown(userId: string): Promise<void> {
  try {
    await AsyncStorage.setItem(guideKey(userId), JSON.stringify({ at: Date.now(), times: ((await guidePast(userId))?.times ?? 0) + 1 }));
  } catch {
    // Shown once more than it should be, at worst.
  }
}
