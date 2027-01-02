/**
 * Bottom tabs, resolved by role.
 *
 * Home, Requests, Messages, Projects, Campaigns. Profile is not a tab: it is
 * reached from the avatar at the top left of every one of them (tap for the side
 * menu, long-press for the account switcher).
 *
 * The bar itself is components/floating-tab-bar.tsx: a detached glass pill,
 * not a full-width strip. On Android its blur can only see content wrapped in a
 * blur target, so every screen is wrapped in TabBlurTarget below.
 *
 * `Tabs` is imported from `expo-router/js-tabs`; the bare `expo-router` export
 * is deprecated.
 */
import { useEffect } from 'react';
import { Redirect } from 'expo-router';
import { Tabs } from 'expo-router/js-tabs';
import * as Haptics from 'expo-haptics';
import {
  FolderKanban,
  Home,
  Megaphone,
  MessageSquare,
  Send,
} from 'lucide-react-native';
import { useSession } from '@/lib/session';
import { useNotificationSummary } from '@/lib/notification-summary';
import { AccountSwitcher } from '@/components/account-switcher';
import { SideMenu } from '@/components/side-menu';
import { FloatingTabBar, TabBlurTarget } from '@/components/floating-tab-bar';
import { TabShell } from '@/components/tab-shell';
import { TabSwipe } from '@/components/tab-swipe';
import { startRealtime, stopRealtime } from '@/lib/realtime';
import { endpoints } from '@/lib/api';
import { fetchShared } from '@/lib/fetch-cache';
import { syncShootReminders, type ShootReminder } from '@/lib/shoot-reminders';

/** Name of the open tab. */
function activeTab(state?: { index: number; routes: { name: string }[] }): string | undefined {
  return state?.routes[state.index]?.name;
}

const TITLES: Record<string, string> = { home: 'Home', requests: 'Requests', messages: 'Messages', projects: 'Projects', campaigns: 'Campaigns' };

export default function TabsLayout() {
  const role = useSession((s) => s.profile?.role);
  const ready = useSession((s) => s.ready);
  const session = useSession((s) => s.session);
  const switching = useSession((s) => s.switching);
  const nobody = useSession((s) => !s.profile && !s.loadingProfile);
  const isCreator = role === 'influencer';

  // Keep the phone's shoot alarms in step with the server list (a reminder made
  // on another device, or after a reinstall). Creators only; silent if the
  // notification permission was never granted.
  useEffect(() => {
    if (!isCreator || !session) return;
    fetchShared('reminders', () => endpoints.listReminders<{ reminders: ShootReminder[] }>()).then((res) => {
      if (res.ok && res.data) void syncShootReminders(res.data.reminders);
    });
  }, [isCreator, session]);
  const signedOut = ready && !session && !switching;

  // Badge counts, polled on a slow cadence by the shared store so the header
  // bell on Home reads one number everywhere. Not started (and torn
  // down immediately) once there is no session — a poll without a token is a
  // request nobody can answer.
  const unreadMessages = useNotificationSummary((s) => s.summary?.unread_messages_count ?? 0);
  // Creators only: a brand's pending ones wait on the creator, not on them.
  const pendingRequests = useNotificationSummary((s) => (isCreator ? s.summary?.pending_requests_count ?? 0 : 0));
  const start = useNotificationSummary((s) => s.start);
  useEffect(() => {
    if (signedOut) return;
    return start();
  }, [start, signedOut]);

  /**
   * Supabase Realtime, sharing the poll's lifecycle. The poll above is now the
   * fallback rather than the only path: a badge that used to take up to 60s to
   * move updates as soon as the row is written, and the requests/projects
   * screens refetch themselves instead of waiting for a navigation.
   *
   * Not torn down here on sign-out — signOut() in lib/session.ts already calls
   * stopRealtime() while the token is still valid, which is the only ordering
   * that avoids a channel reconnecting against a dead session. The cleanup
   * below is for the ordinary unmount (this whole tree also unmounts on
   * sign-out, so a second stopRealtime() is a harmless no-op).
   */
  const userId = useSession((s) => s.session?.user.id);
  useEffect(() => {
    if (signedOut || !userId) return;
    startRealtime(userId);
    return () => stopRealtime();
  }, [userId, signedOut]);

  /**
   * The tab tree must not survive its session. Sign-out from a screen that is
   * itself a tab would otherwise leave all of them mounted behind the new route,
   * each one revalidating on focus with no token. Unmounting the whole group
   * the moment the session goes is what makes "no stray requests after
   * sign-out" structural rather than a matter of getting every screen right.
   */
  // Mid account-switch the tabs are taken down right here and built again for the new
  // account. They used to go to the entry screen and back, which with the notification's own
  // page was four screen changes in a moment; the phone could stop on an empty one, white
  // until the app was restarted (2027-01-02). The root layout covers this with "Switching account…".
  if (switching) return null;
  // Signed out, or signed in with no profile to show: the entry screen sorts out both.
  if (signedOut || (session && nobody)) return <Redirect href="/" />;

  return (
    <>
      <Tabs
        // A tick under the thumb on every tab change. Selection feedback is the
        // lightest haptic there is — right for something you do constantly.
        screenListeners={{
          tabPress: () => {
            void Haptics.selectionAsync();
          },
        }}
        tabBar={(props) => <FloatingTabBar {...props} />}
        // Swipe left/right anywhere on a tab to move to the next/previous one.
        screenLayout={({ children, route, navigation }) => (
          <TabBlurTarget routeKey={route.key}>
            <TabSwipe
              routeName={route.name}
              activeRouteName={activeTab(navigation.getState())}
              onNavigate={(name) => navigation.navigate(name)}
            >
              <TabShell name={route.name} title={TITLES[route.name] ?? ''}>{children}</TabShell>
            </TabSwipe>
          </TabBlurTarget>
        )}
        screenOptions={{
          headerShown: false,
          // Never 'shift' or 'fade': both keep a tab invisible until their
          // animation finishes, which left Profile blank on iPhones. The slide
          // is in components/tab-swipe.tsx.
          animation: 'none',
        }}
      >
        <Tabs.Screen
          name="home"
          options={{
            title: 'Home',
            tabBarIcon: ({ color, size }) => <Home color={color} size={size} />,
          }}
        />

        <Tabs.Screen
          name="requests"
          options={{
            title: 'Requests',
            tabBarBadge: pendingRequests > 0 ? (pendingRequests > 99 ? '99+' : String(pendingRequests)) : undefined,
            tabBarIcon: ({ color, size }) => <Send color={color} size={size} />,
          }}
        />

        <Tabs.Screen
          name="messages"
          options={{
            title: 'Messages',
            tabBarBadge: unreadMessages > 0 ? (unreadMessages > 99 ? '99+' : String(unreadMessages)) : undefined,
            tabBarIcon: ({ color, size }) => <MessageSquare color={color} size={size} />,
          }}
        />

        <Tabs.Screen
          name="projects"
          options={{
            title: 'Projects',
            tabBarIcon: ({ color, size }) => <FolderKanban color={color} size={size} />,
          }}
        />

        <Tabs.Screen
          name="campaigns"
          options={{
            title: 'Campaigns',
            tabBarIcon: ({ color, size }) => <Megaphone color={color} size={size} />,
          }}
        />
      </Tabs>

      {/* Mounted once each, over the tab bar. The avatar opens them
          (components/profile-avatar-button.tsx): a tap the menu, a long-press the
          switcher. */}
      <SideMenu />
      <AccountSwitcher />
    </>
  );
}
