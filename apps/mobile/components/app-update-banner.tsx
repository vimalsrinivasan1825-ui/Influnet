/**
 * The visible half of lib/use-app-update.ts. Test builds only: the live app
 * downloads quietly instead (lib/update-policy.ts).
 *
 * One card in the middle of the screen, over a blurred background, for the whole
 * update: "New update available" with an Update button, then a progress bar
 * with the percentage while it downloads, then "Update ready" with a "Restart
 * app" button, on iOS and Android alike. It does not move and has no close: the
 * app behind it is blurred and out of reach until the restart, so the update
 * cannot be missed or left half-applied. If a download fails, the card says so
 * and offers Try again; if a restart does, it says to close and reopen.
 *
 * This replaces the slim bar that used to sit above the tab bar, which jumped
 * as the tab bar and the keyboard moved.
 *
 * Blur: iOS and Android binaries that carry expo-blur get a real blur on iOS; an
 * Android binary or an older one gets a darker scrim, which reads the same way.
 */
import { useEffect } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import * as Updates from 'expo-updates';
import { requireOptionalNativeModule } from 'expo';
import { BlurView } from 'expo-blur';
import { Download, RefreshCw } from 'lucide-react-native';
import { useTheme } from '@/lib/theme';
import { useQuietUpdate } from '@/lib/quiet-update';
import { quietUpdates } from '@/lib/update-policy';
import { useAppUpdate, type AppUpdateState } from '@/lib/use-app-update';
import { Button, Txt } from './ui';

const HAS_BLUR = Platform.OS === 'ios' && requireOptionalNativeModule('ExpoBlur') != null;
const BAR_W = 240;

const COPY: Record<Exclude<AppUpdateState, 'idle'>, { title: string; body: string; button?: string }> = {
  available: {
    title: 'New update available',
    body: 'A newer version of Influnet is ready. Update to get the latest fixes.',
    button: 'Update now',
  },
  downloading: { title: 'Downloading update', body: 'Keep the app open. This takes a few seconds.' },
  ready: {
    title: 'Update ready',
    body: 'Restart the app to start using the new version. It only takes a second.',
    button: 'Restart app',
  },
  // Read by someone whose phone froze mid-restart, so it says what to do.
  restarting: {
    title: 'Restarting',
    body: 'This takes a few seconds. If nothing happens, close Influnet and open it again.',
  },
  stuck: {
    title: "Couldn't restart",
    body: 'Close Influnet fully and open it again to use the new version, or try once more.',
    button: 'Restart app',
  },
  error: { title: "Couldn't download", body: 'Check your connection and try again.', button: 'Try again' },
};

function ProgressBar({ progress }: { progress: number | undefined }) {
  const t = useTheme();
  const sweep = useSharedValue(0);
  const known = typeof progress === 'number' && progress > 0;
  useEffect(() => {
    if (known) return;
    sweep.value = 0;
    sweep.value = withRepeat(withTiming(1, { duration: 1200, easing: Easing.inOut(Easing.cubic) }), -1);
  }, [known, sweep]);
  const fill = useAnimatedStyle(() => ({ width: BAR_W * Math.min(1, Math.max(0.04, progress ?? 0)) }));
  const seg = useAnimatedStyle(() => ({ transform: [{ translateX: -90 + sweep.value * (BAR_W + 90) }] }));
  return (
    <View style={{ width: BAR_W, height: 8, borderRadius: 4, overflow: 'hidden', backgroundColor: t.color.hairlineStrong }}>
      {known ? (
        <Animated.View style={[{ height: 8, borderRadius: 4, backgroundColor: t.color.brand }, fill]} />
      ) : (
        <Animated.View style={[{ width: 90, height: 8, borderRadius: 4, backgroundColor: t.color.brand }, seg]} />
      )}
    </View>
  );
}

/** The live app updates quietly; every other build gets the card. */
export function AppUpdateBanner({ enabled }: { enabled: boolean }) {
  return quietUpdates(Updates.channel) ? <QuietUpdate enabled={enabled} /> : <UpdateCard enabled={enabled} />;
}

function QuietUpdate({ enabled }: { enabled: boolean }) {
  useQuietUpdate(enabled);
  return null;
}

function UpdateCard({ enabled }: { enabled: boolean }) {
  const t = useTheme();
  const { state, download, restart } = useAppUpdate(enabled);
  const { downloadProgress } = Updates.useUpdates();

  if (state === 'idle') return null;

  const pct = typeof downloadProgress === 'number' ? Math.round(Math.min(1, downloadProgress) * 100) : null;
  const copy = COPY[state];
  const busy = state === 'downloading' || state === 'restarting';
  const downloaded = state === 'ready' || state === 'restarting' || state === 'stuck';
  const Icon = downloaded ? RefreshCw : Download;

  return (
    <View
      style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center', padding: t.spacing.xl, zIndex: 1000, elevation: 1000 }]}
      // Swallows every touch, so nothing behind the card can be used.
      onStartShouldSetResponder={() => true}
      accessibilityViewIsModal
    >
      {HAS_BLUR ? (
        <BlurView intensity={45} tint={t.scheme === 'dark' ? 'dark' : 'light'} style={StyleSheet.absoluteFill} />
      ) : null}
      <View style={[StyleSheet.absoluteFill, { backgroundColor: HAS_BLUR ? 'rgba(12,12,18,0.28)' : 'rgba(12,12,18,0.66)' }]} />

      <View
        style={{
          width: '100%',
          maxWidth: 360,
          backgroundColor: t.color.surfaceCard,
          borderRadius: 28,
          paddingHorizontal: 24,
          paddingTop: 26,
          paddingBottom: 22,
          alignItems: 'center',
          gap: 10,
          ...t.shadows.pop,
        }}
      >
        <View style={{ width: 56, height: 56, borderRadius: 18, backgroundColor: t.color.brandSoft, alignItems: 'center', justifyContent: 'center' }}>
          <Icon size={26} color={t.color.brand} />
        </View>

        <Txt style={{ fontSize: 21, fontWeight: '700', letterSpacing: -0.4, textAlign: 'center' }}>
          {copy.title}
        </Txt>
        <Txt tone="muted" style={{ fontSize: 15, lineHeight: 22, textAlign: 'center' }}>
          {copy.body}
        </Txt>

        {busy ? (
          <View style={{ alignItems: 'center', gap: 10, marginTop: 10, marginBottom: 4 }}>
            <ProgressBar progress={state === 'downloading' ? downloadProgress : undefined} />
            {state === 'downloading' ? (
              <Txt style={{ fontSize: 13.5, fontWeight: '600', color: t.color.contentSoft }}>{pct !== null && pct > 0 ? `${pct}%` : 'Starting…'}</Txt>
            ) : null}
          </View>
        ) : (
          <View style={{ alignSelf: 'stretch', marginTop: 12 }}>
            <Button label={copy.button ?? ''} onPress={downloaded ? restart : () => void download()} />
          </View>
        )}
      </View>
    </View>
  );
}
