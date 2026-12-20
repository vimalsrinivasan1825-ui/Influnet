/**
 * Bottom tabs, resolved by role.
 *
 * Five destinations, the mobile ceiling: Home, Campaigns, Requests, Messages,
 * Projects. Profile is no longer a tab — it is reached from the avatar
 * top-right on every tab root (tap → Profile, long-press → account switcher),
 * which freed the fifth slot for Campaigns. The maintenance surfaces
 * (connections, activity, settings, verification) stay under Profile as pushed
 * screens.
 *
 * Both roles get the same five: a collaboration request is one object seen from
 * two ends — creators read the inbox, brands read the outbox — and the campaign
 * board is live on web now too, so surfacing it here no longer puts mobile
 * ahead of web.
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
import { FloatingTabBar, TabBlurTarget } from '@/components/floating-tab-bar';
import { TabSwipe } from '@/components/tab-swipe';
import { Easing } from 'react-native';
import { startRealtime, stopRealtime } from '@/lib/realtime';
import { endpoints } from '@/lib/api';
import { syncShootReminders, type ShootReminder } from '@/lib/shoot-reminders';

export default function TabsLayout() {
  const role = useSession((s) => s.profile?.role);
  const ready = useSession((s) => s.ready);
  const session = useSession((s) => s.session);
  const switching = useSession((s) => s.switching);
  const isCreator = role === 'influencer';

  // Keep the phone's shoot alarms in step with the server list (a reminder made
  // on another device, or after a reinstall). Creators only; silent if the
  // notification permission was never granted.
  useEffect(() => {
    if (!isCreator || !session) return;
    endpoints.listReminders<{ reminders: ShootReminder[] }>().then((res) => {
      if (res.ok && res.data) void syncShootReminders(res.data.reminders);
    });
  }, [isCreator, session]);
  const signedOut = ready && !session && !switching;
  // Mid account-switch: bounce to the entry gate so this whole tree unmounts
  // and then remounts CLEAN on the new session — otherwise the tabs keep their
  // mounted state and their cached data belongs to the previous account.
  const midSwitch = switching;

  // Badge counts, polled on a slow cadence by the shared store so the header
  // bell on Home reads the same numbers these tabs do. Not started (and torn
  // down immediately) once there is no session — a poll without a token is a
  // request nobody can answer.
  const summary = useNotificationSummary((s) => s.summary);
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
   * itself a tab would otherwise leave all five mounted behind the new route,
   * each one revalidating on focus with no token. Unmounting the whole group
   * the moment the session goes is what makes "no stray requests after
   * sign-out" structural rather than a matter of getting every screen right.
   */
  if (signedOut || midSwitch) return <Redirect href="/" />;

  const badge = (n?: number) => (n && n > 0 ? (n > 99 ? '99+' : String(n)) : undefined);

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
            <TabSwipe routeName={route.name} onNavigate={(name) => navigation.navigate(name)}>
              {children}
            </TabSwipe>
          </TabBlurTarget>
        )}
        screenOptions={{
          headerShown: false,
          // The new tab slides in from the side it sits on, so a tap on the
          // bar and a swipe on the screen read as the same movement.
          animation: 'shift',
          transitionSpec: { animation: 'timing', config: { duration: 280, easing: Easing.out(Easing.cubic) } },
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
          name="campaigns"
          options={{
            title: 'Campaigns',
            tabBarIcon: ({ color, size }) => <Megaphone color={color} size={size} />,
          }}
        />

        <Tabs.Screen
          name="requests"
          options={{
            title: isCreator ? 'Requests' : 'Sent',
            // The badge stays creator-only — it counts requests awaiting *your*
            // reply, and a brand's own outgoing requests never wait on them.
            tabBarBadge: isCreator ? badge(summary?.pending_requests_count) : undefined,
            tabBarIcon: ({ color, size }) => <Send color={color} size={size} />,
          }}
        />

        <Tabs.Screen
          name="messages"
          options={{
            title: 'Messages',
            tabBarBadge: badge(summary?.unread_messages_count),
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
      </Tabs>

      {/* Mounted once, driven by useAccountSheet — opened from the long-press on
          the avatar (components/profile-avatar-button.tsx) and from the "Switch
          account" row in Profile. */}
      <AccountSwitcher />
    </>
  );
}
