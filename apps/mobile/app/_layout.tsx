import '@/lib/platform-setup';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, AppState, Platform, StyleSheet, View } from 'react-native';
import { Stack, usePathname, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import * as Updates from 'expo-updates';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useFonts } from 'expo-font';
import { palette } from '@influnet/tokens';
import { ThemeProvider } from '@/lib/theme';
import { FONT_ASSETS, fontStyle } from '@/lib/fonts';
import { useSession } from '@/lib/session';
import { getStoredSession } from '@/lib/accounts';
import { inCollabFrame } from '@/lib/first-collab';
import { endpoints, setUnauthorizedHandler } from '@/lib/api';
import { inzuSwitch } from '@/lib/inzu';
import { logger } from '@/lib/logger';
import { syncPushToken, usePushNotificationRouting } from '@/lib/push';
import { sendPushAnswers } from '@/lib/push-answers';
import { readInstallOnce } from '@/lib/brought-by';
import { BootScreen, BrandSplash } from '@/components/brand/splash';
import { introOver } from '@/lib/intro';
import { introSeen, markIntroSeen } from '@/lib/intro-once';
import { useBootProgress } from '@/lib/use-boot-progress';
import { ErrorBoundary } from '@/components/error-boundary';
import { AppUpdateBanner } from '@/components/app-update-banner';
import { NotificationToastHost } from '@/components/notification-toast-host';
import { AppCardHost } from '@/components/app-card';
import { AppRatingHost } from '@/components/app-rating-prompt';
import { AnnouncementHost } from '@/components/announcement-host';
import { PushAskHost, PushPrompt } from '@/components/push-prompt';
import { StoreUpdateHost } from '@/components/store-update';
import { GuideRoot } from '@/components/guides/guide-root';
import { LevelUpHost } from '@/components/level-up/level-up-host';
import { TodayHost } from '@/components/today-card';
import { LinkRemovedHost } from '@/components/link-removed';
import { SCREEN_ENTER, SCREEN_SLIDE } from '@/lib/screen-motion';
import { UndoHost } from '@/components/undo-host';
import { identify, installGlobalErrorHandler, resetIdentity } from '@/lib/analytics';
import { initMeta, requestTrackingConsent } from '@/lib/meta';

// Hold the native splash so the OS screen hands straight over to the animated
// one. Without this the app flashes its first route between the two.
void SplashScreen.preventAutoHideAsync();

// Chain the JS crash handler at module scope so it is installed before any
// screen mounts — an error thrown during the very first render is exactly the
// kind we most need reported. No-op unless EXPO_PUBLIC_SENTRY_DSN is set.
installGlobalErrorHandler();

// Start the Meta SDK (install / app-open attribution for Ads Manager). Inert on
// binaries built without the native module. See lib/meta.ts.
initMeta();
requestTrackingConsent();

/** Pushed screens on a white page rather than the grey ground. */
const whiteScreen = {
  headerStyle: { backgroundColor: palette.surfaceCard },
  contentStyle: { ...SCREEN_ENTER, backgroundColor: palette.surfaceCard },
};

export default function RootLayout() {
  const router = useRouter();
  const init = useSession((s) => s.init);
  const role = useSession((s) => s.profile?.role);
  const ready = useSession((s) => s.ready);
  const session = useSession((s) => s.session);
  const profile = useSession((s) => s.profile);
  const loadingProfile = useSession((s) => s.loadingProfile);
  const switching = useSession((s) => s.switching);

  const [introDone, setIntroDone] = useState(false);
  // The console's preview of the collab: straight in, and signed out.
  const [preview] = useState(inCollabFrame);
  const [skipIntro] = useState(() => preview || introSeen());

  // Plus Jakarta Sans, the app's only face. A failed load still resolves
  // (`error` set) so a bad font file can never hold the splash forever —
  // the app just renders in the system face.
  const [fontsLoaded, fontError] = useFonts(FONT_ASSETS);
  const fontsReady = fontsLoaded || !!fontError;

  /**
   * The splash must outlast the *profile* fetch, not just the session read.
   *
   * `ready` only means the stored session has been unsealed. A signed-in user
   * still has a /api/profile round trip to go, and the entry gate renders a
   * bare ActivityIndicator for its duration — so exiting on `ready` handed a
   * polished logo straight over to a spinner. Waiting for the profile means the
   * first thing after the animation is the actual app.
   */
  const appReady = ready && !(session && !profile && loadingProfile);

  // ...and, signed in, past Home's data too: the splash hands over to a
  // loaded Home rather than to a skeleton. Also drives the splash's progress
  // bar and status line. See lib/use-boot-progress.ts.
  const boot = useBootProgress(fontsReady);

  useEffect(() => {
    if (!preview) return init();
    useSession.setState({ ready: true });
  }, [init, preview]);

  useEffect(() => {
    if (skipIntro && appReady && fontsReady) {
      introOver();
      setIntroDone(true);
    }
  }, [skipIntro, appReady, fontsReady]);

  // Which creator's page this install came from (Android). Once.
  useEffect(() => void readInstallOnce(), []);

  // Inzu's switch, at every opening. No answer: whatever it said last.
  useEffect(() => {
    const read = () => void endpoints.getAuthConfig<{ inzu?: boolean }>().then((r) => r.ok && inzuSwitch(r.data?.inzu ?? true, Updates.channel === 'preview')).catch(() => {});
    read();
    const sub = AppState.addEventListener('change', (s) => s === 'active' && read());
    return () => sub.remove();
  }, []);

  // Register (or re-register) this device's push token whenever an account
  // becomes active — covers first sign-in, a later app open with a stored
  // session, and switching accounts on the same device. SILENT: it registers only
  // if the person already allowed notifications and never shows the OS prompt;
  // asking is the notifications card's job (components/push-prompt.tsx).
  // It waits for the profile: while signing up the login exists a few seconds before
  // it, the server refuses the phone until then ("Profile not found"), and nothing
  // tried again. New accounts got no notifications until the app was reopened
  // (2026-12-31).
  const hasProfile = !!profile;
  useEffect(() => {
    if (!session || !hasProfile) return;
    void syncPushToken();
    // What they answered while signing up.
    sendPushAnswers();
  }, [session, hasProfile]);

  // Attach analytics events to the signed-in user, and detach on sign-out so
  // the next account on a shared device is not merged into the previous one.
  // No-op unless EXPO_PUBLIC_POSTHOG_KEY is set.
  useEffect(() => {
    if (profile?.id) identify(profile.id, profile.role);
    else resetIdentity();
  }, [profile?.id, profile?.role]);

  // A notification for the other account signed in here opens that account first.
  const pathname = usePathname();
  const pathRef = useRef(pathname);
  pathRef.current = pathname;
  const opening = useRef<Promise<unknown>>(Promise.resolve());
  const openOne = useCallback(async (userId: string) => {
    const { session: now, switchAccount } = useSession.getState();
    if (now?.user.id === userId) return true;
    if (!(await getStoredSession(userId))) return false;
    // The tabs start again on the new account; a screen left open above them would keep the old one's data.
    if (router.canDismiss()) router.dismissAll();
    const res = await switchAccount(userId);
    if (!res.ok) {
      Alert.alert('Could not open that account', res.error ?? 'Please sign in to it again.');
      return false;
    }
    // Only after a switch that had to go through the entry screen. Opening anything before Home would be replaced by it.
    for (let i = 0; i < 30 && pathRef.current === '/'; i += 1) await new Promise((r) => setTimeout(r, 100));
    // The closed screens have slid away by then. A new one on top of that slide can stay empty.
    await new Promise((r) => setTimeout(r, 350));
    return true;
  }, [router]);
  // One at a time: two notifications tapped quickly must not switch through each other.
  const openAccount = useCallback((userId: string) => {
    const next = opening.current.then(() => openOne(userId));
    opening.current = next.catch(() => {});
    return next;
  }, [openOne]);
  usePushNotificationRouting(router, appReady, openAccount);

  // Drop the native splash once ours has PAINTED its first frame — the same
  // logo in the same place, so the swap is invisible. Hiding on mount instead
  // could show a blank white frame while the image decoded. The timer is the
  // net for an image that never reports in.
  const nativeHidden = useRef(false);
  const hideNative = useCallback(() => {
    if (nativeHidden.current) return;
    nativeHidden.current = true;
    void SplashScreen.hideAsync();
  }, []);
  useEffect(() => {
    const timer = setTimeout(hideNative, 800);
    return () => clearTimeout(timer);
  }, [hideNative]);

  /**
   * A 401 on a request that carried a token means the session died server-side.
   * Clear it and send the user back through the entry gate rather than leaving
   * screens showing stale data.
   *
   * Three guards, because a dying session produces a *burst* of 401s (every
   * mounted screen revalidates at once) and the naive version turned each one
   * into its own sign-out + navigation — the flicker loop:
   *
   *   1. handling — at most one teardown is ever in flight.
   *   2. no session — if the store is already empty we are either mid-sign-out
   *      or signed out, and there is nothing left to react to.
   *   3. same session — the rejected token must still be the one we are using.
   *
   * Guard 3 is the subtle one. "Is there a session?" is not the same question as
   * "is it *this* session?". A request issued just before sign-out can take
   * seconds to come back; by then the next account may already be signed in, and
   * that stale 401 would sign the innocent new session out — a user who just
   * logged in gets bounced to the welcome screen for a request that was never
   * theirs. Comparing the token the request actually carried against the current
   * one makes the handler act only on its own session's failure.
   *
   * Destination is '/', not '/login': app/index.tsx is the single place that
   * decides where a given auth state belongs (signed out -> /welcome, pending
   * business -> /pending). Hard-coding a second destination here is what made
   * '/welcome' and '/login' fight each other. Sign-out completes *before* the
   * navigation so the gate reads a settled store — and the navigation is in
   * `finally`, because signOut() clears the store whether or not it throws, so
   * skipping the replace would strand the user on a session-less screen.
   *
   * The `catch` is not decoration. `try/finally` without one re-throws, so the
   * version that had only `finally` still produced the unhandled rejection it
   * was meant to remove — and inside a `void (async …)` there is nothing above
   * it to catch. Swallowed *and* logged: the navigation has to happen anyway,
   * but a teardown failure nobody can see is one nobody will fix.
   */
  const handlingUnauthorized = useRef(false);
  useEffect(() => {
    setUnauthorizedHandler((token, reason) => {
      if (handlingUnauthorized.current) return;
      const session = useSession.getState().session;
      if (!session) return;
      if (session.access_token !== token) return;

      handlingUnauthorized.current = true;
      void (async () => {
        try {
          await useSession.getState().signOut();
        } catch (err) {
          logger.error('sign out after 401 failed', { err });
        } finally {
          router.replace('/');
          handlingUnauthorized.current = false;
          // Signed out on purpose (another phone, or the device list): say so,
          // or it looks like the app lost the login.
          if (reason?.code === 'session_replaced' || reason?.code === 'session_removed') {
            Alert.alert('Signed out', reason.error);
          }
        }
      })();
    });
    return () => setUnauthorizedHandler(null);
  }, [router]);

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        {/* The whole app re-tints itself off the signed-in role. */}
        <ThemeProvider role={preview ? 'influencer' : role}>
          <StatusBar style="dark" />
          {/* Inside ThemeProvider so the fallback screen is themed, and around
              the navigator so a render error in any screen is contained
              instead of unmounting the whole app. */}
          <ErrorBoundary label="root">
            {/* A browser can open any screen first, before we know who this is. */}
            {Platform.OS === 'web' && !appReady ? null : <Stack
              screenOptions={{
                // Sideways between screens everywhere, never a zoom or a rise.
                ...SCREEN_SLIDE,
                headerShadowVisible: false,
                headerStyle: { backgroundColor: palette.surface },
                headerTitleStyle: { fontSize: 18, ...fontStyle('600'), color: palette.content },
                headerBackButtonDisplayMode: 'minimal',
                headerTintColor: palette.content,
                contentStyle: { ...SCREEN_ENTER, backgroundColor: palette.surface },
              }}
            >
              <Stack.Screen name="index" options={{ headerShown: false }} />
              <Stack.Screen name="(auth)" options={{ headerShown: false }} />
              <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
              {/* Opened from the avatar on every tab. Owns its header, back
                  button included, so no native bar. */}
              <Stack.Screen name="profile" options={{ headerShown: false }} />
              <Stack.Screen name="notifications" options={{ title: 'Notifications', ...whiteScreen }} />
              <Stack.Screen name="activity" options={{ title: 'My activity' }} />
              <Stack.Screen name="connections" options={{ title: 'Connections' }} />
              <Stack.Screen name="settings" options={{ title: 'Settings' }} />
              <Stack.Screen name="blocked-accounts" options={{ title: 'Blocked accounts' }} />
              <Stack.Screen name="devices" options={{ title: 'Devices and access' }} />
              <Stack.Screen name="contacts" options={{ title: 'Contacts' }} />
              <Stack.Screen name="contact" options={{ title: 'Contact' }} />
              <Stack.Screen name="reminders" options={{ title: 'Shooting reminders' }} />
              <Stack.Screen name="reminder" options={{ title: 'Reminder' }} />
              <Stack.Screen name="personal-project" options={{ title: 'External project', ...whiteScreen }} />
              <Stack.Screen name="external-project" options={{ headerShown: false }} />
              <Stack.Screen name="email-preferences" options={{ title: 'Email' }} />
              <Stack.Screen name="verification" options={{ title: 'Verify Instagram' }} />
              <Stack.Screen name="verification-guide" options={{ title: 'How to verify' }} />
              <Stack.Screen name="guides" options={{ title: 'How things work' }} />
              <Stack.Screen name="ask" options={{ title: 'Search', ...whiteScreen }} />
              <Stack.Screen name="links" options={{ title: 'Your links', ...whiteScreen }} />
              <Stack.Screen name="how-it-works" options={{ headerShown: false }} />
              <Stack.Screen name="brought-by" options={{ headerShown: false }} />
              <Stack.Screen name="work-with/[username]" options={{ headerShown: false }} />
              <Stack.Screen name="bio-line" options={{ title: 'Instagram bio', ...whiteScreen }} />
              <Stack.Screen name="search" options={{ title: 'Find creator' }} />
              <Stack.Screen name="creator/[username]" options={{ headerShown: false, ...whiteScreen }} />
              <Stack.Screen name="creator/public/[username]" options={{ headerShown: false }} />
              <Stack.Screen name="business/[username]" options={{ headerShown: false, ...whiteScreen }} />
              <Stack.Screen name="portfolio/index" options={{ title: 'Your work' }} />
              <Stack.Screen name="reviews" options={{ title: 'Brand ratings' }} />
              <Stack.Screen name="notification-settings" options={{ title: 'Notifications' }} />
              <Stack.Screen name="legal" options={{ title: 'Legal' }} />
              <Stack.Screen name="portfolio/add" options={{ title: 'Add past work' }} />
              {/* Campaign and project own their header: a picture with round
                  buttons over it (components/detail-screen.tsx). */}
              {/* Unregistered screens fall back to their file path as the title —
                  this one showed "campaigns/[id]" in the header. */}
              <Stack.Screen name="campaigns/[id]" options={{ headerShown: false }} />
              <Stack.Screen name="campaigns/new" options={{ title: 'New campaign', ...whiteScreen }} />
              <Stack.Screen name="requests/new" options={{ title: 'Send a request' }} />
              <Stack.Screen name="requests/[id]" options={{ title: 'Request', ...whiteScreen }} />
              {/* Draws its own bar, so the name and the menu in it take taps. Swipe-back
                  starts at the edge only: a drag on a message is a reply. */}
              <Stack.Screen name="conversations/[id]" options={{ headerShown: false, fullScreenGestureEnabled: false, ...whiteScreen }} />
              {/* Swipe-back starts at the edge only: a drag to the right is "slide to approve". */}
              <Stack.Screen name="projects/[id]/index" options={{ headerShown: false, fullScreenGestureEnabled: false }} />
              <Stack.Screen name="projects/[id]/stage/[stage]" options={{ title: '', fullScreenGestureEnabled: false, ...whiteScreen }} />
              <Stack.Screen name="projects/[id]/agreement" options={{ title: 'Agreement', fullScreenGestureEnabled: false, ...whiteScreen }} />
              <Stack.Screen name="projects/[id]/change-requests" options={{ title: 'Change the deal', ...whiteScreen }} />
              <Stack.Screen name="projects/[id]/activity" options={{ title: 'Everything that happened', ...whiteScreen }} />
              <Stack.Screen name="projects/[id]/files" options={{ title: 'Files and receipts', ...whiteScreen }} />
              <Stack.Screen name="projects/deleted" options={{ title: 'Deleted projects', ...whiteScreen }} />
              <Stack.Screen name="projects/finished" options={{ title: 'Finished', ...whiteScreen }} />
              <Stack.Screen name="setup/[item]" options={{ title: '', ...whiteScreen }} />
              <Stack.Screen name="edit-profile" options={{ title: 'Edit profile' }} />
              <Stack.Screen name="social-accounts" options={{ title: 'Social accounts' }} />
              <Stack.Screen name="social-analytics" options={{ title: 'Your socials' }} />
              <Stack.Screen name="profile-design" options={{ title: 'Customize profile' }} />
              <Stack.Screen name="page-designs/index" options={{ title: 'Your public page' }} />
              <Stack.Screen name="page-designs/[id]" options={{ headerShown: false, fullScreenGestureEnabled: false, ...whiteScreen }} />
              {/* Directory route: the screen name is the file path, so
                  app/support/index.tsx registers as "support/index" — same
                  convention as projects/[id]/index above. */}
              <Stack.Screen name="support/index" options={{ headerShown: false, ...whiteScreen }} />
              <Stack.Screen name="support/[id]" options={{ headerShown: false }} />
              <Stack.Screen name="feedback" options={{ title: 'Send feedback' }} />
              <Stack.Screen name="business-verification" options={{ title: 'Verify your business', ...whiteScreen }} />
              <Stack.Screen name="verify-business-email" options={{ title: 'Business email' }} />
              <Stack.Screen name="billing" options={{ title: 'Plan & billing' }} />
              {/* Owns its header: round buttons over the medal. */}
              {/* Fades when the medal itself travels from the card: a screen
                  sliding sideways underneath it would break the hand-over. */}
              <Stack.Screen
                name="level/index"
                options={({ route }) => ({
                  headerShown: false,
                  ...((route.params as { from?: string } | undefined)?.from === 'card' ? { animation: 'fade', animationDuration: 500, animationMatchesGesture: false } : SCREEN_SLIDE),
                })}
              />
              <Stack.Screen name="level/stars" options={{ headerShown: false }} />
              <Stack.Screen name="profile-viewers" options={{ title: 'Who viewed your profile' }} />
              <Stack.Screen name="insights" options={{ headerShown: false }} />
              <Stack.Screen name="first-collab/index" options={{ headerShown: false }} />
              <Stack.Screen name="first-collab/chat" options={{ headerShown: false }} />
              <Stack.Screen name="first-collab/preview" options={{ headerShown: false }} />
            </Stack>}
          </ErrorBoundary>

          {/* Covers the first frame until the stored session has been read and
              the first screen's data is in, so nothing renders signed-out and
              swaps to signed-in, and Home opens loaded rather than skeletal. */}
          {introDone && switching ? <View style={StyleSheet.absoluteFill}><BootScreen status="Switching account…" /></View> : null}
          {!introDone && skipIntro ? <View style={StyleSheet.absoluteFill}><BootScreen status={boot.status} /></View> : null}
          {!introDone && !skipIntro ? (
            <BrandSplash
              canExit={appReady && fontsReady && boot.done}
              fontsReady={fontsReady}
              progress={boot.progress}
              status={boot.status}
              onReady={hideNative}
              onDone={() => {
                markIntroSeen();
                setIntroDone(true);
              }}
            />
          ) : null}

          {/* Only after the intro has played — a download nudge fighting the
              splash animation for attention is the wrong first impression. */}
          <AppUpdateBanner enabled={introDone} />

          {/* An iPhone too old to update itself: the App Store, before the other
              pop-ups (lib/store-update.ts). */}
          <StoreUpdateHost enabled={introDone} />

          {/* Level, stars and badges: the daily star, "+5 stars" and the
              celebrations (migration 216). Under the notification card. */}
          <LevelUpHost enabled={introDone} />

          {/* Their Influnet link is gone from Instagram. The others wait for it (migration 258). */}
          <LinkRemovedHost enabled={introDone} />

          {/* What is waiting on them, each time the app is opened. After the star. */}
          <TodayHost enabled={introDone} />

          {/* "Are you sure?", then five seconds to take it back (lib/pending-act.ts). */}
          <UndoHost />

          {/* Incoming notifications slide in over everything. Last child so it
              sits on top; harmless while signed out — the queue only fills from
              lib/realtime.ts, which needs a session. */}
          <NotificationToastHost enabled={introDone} />

          {/* Admin broadcasts shown in-app: a banner under the header or a
              one-time pop-up (migration 157). */}
          <AnnouncementHost ready={introDone} />

          {/* The console's own cards, last in line (migration 245). */}
          <AppCardHost enabled={introDone} />
          <AppRatingHost />

          {/* The explanation shown before the OS notification prompt: after a meaningful
              action, and to creators and brands at each opening until they are on (lib/push-prompt.ts). */}
          <PushAskHost enabled={introDone} />
          <PushPrompt />

          {/* Contextual guide auto-run + the guide modal. No-ops while signed
              out or for admins. */}
          {Platform.OS !== 'web' || introDone ? <GuideRoot /> : null}
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
