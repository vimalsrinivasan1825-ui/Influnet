import { useCallback, useRef, useState } from 'react';
import { Alert, Linking, Platform, Pressable, View } from 'react-native';
import { useFocusEffect, useRouter, type Href } from 'expo-router';
import Constants from 'expo-constants';
import * as Updates from 'expo-updates';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import {
  BadgeCheck,
  Bell,
  ChevronRight,
  CirclePlay,
  Eye,
  FileText,
  History,
  LifeBuoy,
  LogOut,
  Mail,
  MessageSquareHeart,
  Palette,
  Link2,
  Pencil,
  RefreshCw,
  Share2,
  ShieldOff,
  Smartphone,
  Star,
  Store,
  Trash2,
  Users,
} from 'lucide-react-native';
import { useTheme } from '@/lib/theme';
import { checkDesigns, useDesigns } from '@/lib/page-designs/store';
import { appVersion, LAST_COMMIT_TIME, nativeBuildLabel } from '@/lib/build-info';
import { useSession, useSignOutAction } from '@/lib/session';
import { useAccountSheet } from '@/lib/use-account-sheet';
import { markAllFetchStale } from '@/lib/fetch-cache';
import { SUPPORT_EMAIL } from '@influnet/core';
import { API_BASE_URL } from '@/lib/supabase';
import { endpoints } from '@/lib/api';
import { getPushOsStatus } from '@/lib/push';
import { rateApp, useAppRated } from '@/lib/app-rating';
import { ProBar } from '@/components/pro-bar';
import { ProRing } from '@/components/pro/pro-ring';
import {
  Avatar,
  Button,
  Card,
  ScreenScroll,
  SETTING_TINT,
  SettingsGroup,
  SettingsRow,
  Sheet,
  Txt,
  VerifiedBadge,
  type SheetRef,
} from '@/components/ui';

// Only accounts in this list will see internal diagnostic tools in Settings.
const DEVELOPER_EMAILS = [
  'vimal@gmail.com',
];

export default function SettingsScreen() {
  const t = useTheme();
  const router = useRouter();
  const { profile } = useSession();
  const { signOut, signingOut } = useSignOutAction();
  const deleteSheet = useRef<SheetRef>(null);
  const [deleteReason, setDeleteReason] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  /**
   * In-app account deletion (App Store guideline 5.1.1(v): an account created
   * in the app has to be deletable in the app). The server records a tombstone
   * before the delete and refuses while a project is still active — that 409 is
   * shown here rather than treated as a failure.
   */
  const confirmDelete = async () => {
    setDeleting(true);
    setDeleteError('');
    const res = await endpoints.deleteAccount<{ ok?: boolean }>(
      deleteReason ? { reason_code: deleteReason } : undefined,
    );
    setDeleting(false);
    if (!res.ok) {
      setDeleteError(res.error || 'We could not delete your account. Please try again.');
      return;
    }
    deleteSheet.current?.close();
    await signOut();
  };
  const [testingPush, setTestingPush] = useState(false);
  const isCreator = profile?.role === 'influencer';
  const isBusiness = profile?.role === 'business_owner';
  const approval = profile?.approval_status;
  const name = (isBusiness ? profile?.company_name : null) ?? profile?.name ?? 'Your profile';
  const username = profile?.username ?? null;

  const rated = useAppRated((s) => s.rated);
  const designs = useDesigns((s) => s.open);
  /** On, off or not asked yet, for the row's right-hand side. */
  const [pushOn, setPushOn] = useState<string | null>(null);
  useFocusEffect(
    useCallback(() => {
      void getPushOsStatus().then((s) => setPushOn(s === 'granted' ? 'On' : 'Off'));
      checkDesigns();
    }, []),
  );

  /** Pull the latest numbers from their linked accounts. */
  const [refreshing, setRefreshing] = useState(false);
  async function refreshNumbers() {
    setRefreshing(true);
    const res = await endpoints.refreshProfile();
    setRefreshing(false);
    markAllFetchStale();
    Alert.alert(res.ok ? 'Your numbers are up to date' : 'Could not refresh', res.ok ? undefined : res.error ?? 'Please try again.');
  }

  // The switcher belongs to the tabs, under this screen, so go back to them first.
  const switchAccount = () => {
    router.dismissTo('/home');
    useAccountSheet.getState().open();
  };

  const showDiagnostics =
    Boolean(profile?.email) && DEVELOPER_EMAILS.includes(String(profile?.email).toLowerCase());

  async function testPushRegistration() {
    setTestingPush(true);
    try {
      if (!Device.isDevice) {
        Alert.alert("Push Error", "This is not a physical device. Push tokens require a physical Android or iOS device.");
        return;
      }
      const existing = await Notifications.getPermissionsAsync();
      let status = existing.status;
      if (status !== 'granted') {
        const requested = await Notifications.requestPermissionsAsync();
        status = requested.status;
      }
      if (status !== 'granted') {
        Alert.alert("Permission Denied", `Notification permission is '${status}'. Please go to Android Settings -> Apps -> Influnet and turn on Notifications.`);
        return;
      }
      const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
      if (!projectId) {
        Alert.alert("Configuration Error", "No EAS projectId configured in this build.");
        return;
      }
      const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
      const res = await endpoints.registerPushToken<{ ok?: boolean; reason?: string }>(token);
      // The route answers 200 even when it could not STORE the token, so the
      // body is the verdict — checking res.ok alone reported success on a
      // write that never happened.
      if (!res.ok || res.data?.ok !== true) {
        Alert.alert(
          'Server Registration Failed',
          `Got a token from Expo, but the server did not store it.\n\n` +
            `Reason: ${res.data?.reason ?? res.error ?? 'unknown'}\n\nToken: ${token.slice(0, 30)}...`,
        );
        return;
      }
      Alert.alert("Push Registered Successfully! 🎉", `Token: ${token.slice(0, 30)}...\n\nYour device is now registered to receive push notifications! Check 'npm run check:push' now.`);
    } catch (err: any) {
      Alert.alert("Push Registration Error", err?.message ?? String(err));
    } finally {
      setTestingPush(false);
    }
  }

  return (
    <View style={{ flex: 1 }}>
      <ScreenScroll>
        {/* Who you are, and the way to your profile. */}
        <Pressable
          onPress={() => router.push('/profile')}
          accessibilityRole="button"
          accessibilityLabel={`${name}. Open your profile`}
          style={({ pressed }) => ({
            flexDirection: 'row',
            alignItems: 'center',
            gap: 14,
            padding: 16,
            borderRadius: 24,
            backgroundColor: pressed ? t.color.surfaceMuted : t.color.surfaceCard,
          })}
        >
          <ProRing size={62}>
            {(inner) => <Avatar uri={isBusiness ? profile?.logo_url : profile?.avatar_url} name={name} size={inner} />}
          </ProRing>
          <View style={{ flex: 1, gap: 1 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
              <Txt variant="title2" numberOfLines={1} style={{ flexShrink: 1 }}>{name}</Txt>
              {profile?.verified_badge ? <VerifiedBadge size={17} /> : null}
            </View>
            <Txt variant="footnote" tone="muted" numberOfLines={1}>{profile?.email}</Txt>
            <Txt variant="footnote" tone="muted">
              {isCreator ? 'Creator' : isBusiness ? 'Business' : 'Admin'}
              {username ? ` · @${username}` : ''}
            </Txt>
          </View>
          <ChevronRight size={18} color={t.color.contentMuted} />
        </Pressable>

        <ProBar />

        {showDiagnostics ? (
          <SettingsGroup title="Developer only">
            <SettingsRow icon={Bell} title="Test push notifications" busy={testingPush} onPress={testPushRegistration} />
          </SettingsGroup>
        ) : null}

        {isCreator || isBusiness ? (
          <SettingsGroup title="Profile">
            <SettingsRow
              icon={Pencil}
              tint={SETTING_TINT.pink}
              title="Edit profile"
              hint={isCreator ? 'Name, bio, handles and more' : 'Company details, logo and more'}
              onPress={() => router.push('/edit-profile')}
            />
            {/* Both open the same screen a real visitor gets, inside the app. */}
            {username ? (
              <SettingsRow
                icon={Eye}
                tint={SETTING_TINT.purple}
                title="Preview public profile"
                hint={isCreator ? 'See yourself the way a brand does' : 'See yourself the way a creator does'}
                onPress={() =>
                  router.push(
                    isCreator
                      ? { pathname: '/creator/public/[username]', params: { username } }
                      : { pathname: '/business/[username]', params: { username } },
                  )
                }
              />
            ) : null}
            {isCreator ? (
              <SettingsRow
                icon={Palette}
                tint={SETTING_TINT.orange}
                title="Profile design"
                hint={designs ? 'New looks you can get with your stars' : 'Pick a look for each section'}
                onPress={() => router.push(designs ? '/page-designs' : '/profile-design')}
              />
            ) : null}
            {isCreator ? (
              <SettingsRow
                icon={Link2}
                tint={SETTING_TINT.teal}
                title="Your links"
                hint="Shop, blog, podcast or course"
                onPress={() => router.push('/links')}
              />
            ) : null}
            {isCreator ? (
              <SettingsRow
                icon={Share2}
                tint={SETTING_TINT.blue}
                title="Social accounts"
                hint="Instagram, YouTube, Facebook and more"
                onPress={() => router.push('/social-accounts')}
              />
            ) : null}
            {isCreator ? (
              <SettingsRow
                icon={BadgeCheck}
                tint={SETTING_TINT.green}
                title="Instagram"
                hint={profile?.verified_badge ? 'Verified. Change it here' : 'Not verified. Verify it or change it'}
                onPress={() => router.push('/verification')}
              />
            ) : null}
            {isBusiness ? (
              <SettingsRow
                icon={Store}
                tint={SETTING_TINT.purple}
                title="Verify your business"
                hint={approval === 'approved' ? 'Verified' : 'Send a paper or other details'}
                value={approval === 'approved' ? 'Verified' : undefined}
                onPress={() => router.push('/business-verification')}
              />
            ) : null}
            {isBusiness ? (
              <SettingsRow
                icon={BadgeCheck}
                tint={SETTING_TINT.green}
                title="Verify business email"
                hint="Raises your verification score"
                onPress={() => router.push('/verify-business-email' as Href)}
              />
            ) : null}
            {isCreator ? (
              <SettingsRow
                icon={RefreshCw}
                tint={SETTING_TINT.teal}
                title="Refresh my numbers"
                action
                hint="Get the latest from your accounts"
                busy={refreshing}
                onPress={() => void refreshNumbers()}
              />
            ) : null}
          </SettingsGroup>
        ) : null}

        <SettingsGroup title="Settings">
          <SettingsRow
            icon={Bell}
            tint={SETTING_TINT.red}
            title="Notifications"
            value={Platform.OS === 'web' ? null : pushOn}
            onPress={() => router.push('/notification-settings')}
          />
          <SettingsRow icon={Mail} tint={SETTING_TINT.blue} title="Email" hint="Choose which emails you get" onPress={() => router.push('/email-preferences')} />
          <SettingsRow icon={Smartphone} title="Devices" hint="Phones and browsers signed in" onPress={() => router.push('/devices')} />
          <SettingsRow icon={ShieldOff} tint={SETTING_TINT.purple} title="Blocked accounts" hint="People who can’t contact you" onPress={() => router.push('/blocked-accounts')} />
          <SettingsRow icon={History} tint={SETTING_TINT.teal} title="My activity" hint="What has happened on your account" onPress={() => router.push('/activity')} />
        </SettingsGroup>

        <SettingsGroup title="Help">
          <SettingsRow icon={CirclePlay} tint={SETTING_TINT.orange} title="How things work" hint="Every short walkthrough" onPress={() => router.push('/guides' as Href)} />
          <SettingsRow icon={LifeBuoy} tint={SETTING_TINT.green} title="Influnet Support" hint="Chat with our team" onPress={() => router.push('/support')} />
          <SettingsRow icon={MessageSquareHeart} tint={SETTING_TINT.pink} title="Send feedback" hint="An idea, or something confusing" onPress={() => router.push('/feedback')} />
          <SettingsRow icon={Star} tint={SETTING_TINT.gold} title="Rate Influnet" action hint={rated ? 'Thank you for rating us' : Platform.OS === 'ios' ? 'On the App Store' : 'On Google Play'} onPress={() => void rateApp()} />
          <SettingsRow icon={FileText} title="Legal" hint="Terms, privacy and refunds" onPress={() => router.push('/legal')} />
        </SettingsGroup>

        {profile?.role === 'admin' ? (
          <Card style={{ gap: 4 }}>
            <Txt variant="bodyStrong">Admin tools are on the web</Txt>
            <Txt variant="footnote" tone="muted">
              Approvals, user management and reports are dense, desk-shaped work.
              Sign in at {API_BASE_URL.replace(/^https?:\/\//, '')} to use them.
            </Txt>
          </Card>
        ) : null}

        <SettingsGroup title="Account">
          <SettingsRow icon={Users} tint={SETTING_TINT.blue} title="Switch account" hint="Add or move between accounts" onPress={switchAccount} />
          {/* useSignOutAction signs out first and navigates after. Never the other
              way round: screens that remount while the session is still live fetch
              straight away and get a 401. */}
          <SettingsRow icon={LogOut} title="Sign out" action busy={signingOut} onPress={signOut} />
          <SettingsRow icon={Trash2} title="Delete account" hint="Removes everything, for good" danger onPress={() => deleteSheet.current?.expand()} />
        </SettingsGroup>

        <Txt variant="caption" tone="muted" center>
          Influnet {nativeBuildLabel() ?? appVersion() ?? ''}
        </Txt>
        <Txt variant="caption" tone="muted" center>
          {Updates.isEmbeddedLaunch
            ? 'Running embedded build'
            : Updates.createdAt
              ? `Updated ${Updates.createdAt.toLocaleDateString('en-IN', {
                  day: '2-digit',
                  month: 'short',
                  year: 'numeric',
                })} at ${Updates.createdAt.toLocaleTimeString('en-IN', {
                  hour: '2-digit',
                  minute: '2-digit',
                })}`
              : 'No OTA update info'}
        </Txt>
        {showDiagnostics && Updates.updateId ? (
          <Txt variant="caption" tone="muted" center>
            Update ID: {Updates.updateId.slice(0, 8)}
          </Txt>
        ) : null}
        <Txt variant="caption" tone="muted" center>
          Build Time: {LAST_COMMIT_TIME}
        </Txt>

      </ScreenScroll>

      {/* Sibling of ScreenScroll, never a child of it. Nested inside the
          scroll view this sheet flashed open on its own the moment Settings
          mounted, with nothing pressed — gorhom's BottomSheet expects a
          sibling of a fixed-size container, and measuring itself against
          unbounded scroll content made it resolve to an open snap point
          instead of the index={-1} it was given. Same fix, same reason, as
          the sheets on apps/mobile/app/projects/[id]/index.tsx — see the note
          at the top of that file. Settings was the last screen still nesting
          one. */}
      <Sheet ref={deleteSheet} title="Delete your account?">
        <Txt variant="body" tone="soft">
          This permanently removes your profile, your projects and your messages.
          It cannot be undone. Active projects have to be completed or cancelled
          first, so nobody is left mid-deal.
        </Txt>
        <Txt variant="footnote" tone="muted">
          Tell us why, if you like — it is the only thing we keep, and it is not
          linked to your name or email.
        </Txt>

        <View style={{ gap: 8, marginTop: 4 }}>
          {DELETE_REASONS.map((r) => (
            <Pressable
              key={r.code}
              onPress={() => setDeleteReason(r.code)}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 10,
                borderRadius: 12,
                borderWidth: 1,
                borderColor: deleteReason === r.code ? t.color.brand : t.color.hairline,
                backgroundColor: deleteReason === r.code ? t.color.brandSoft : t.color.surfaceCard,
                paddingVertical: 10,
                paddingHorizontal: 12,
              }}
            >
              <Txt variant="body">{r.label}</Txt>
            </Pressable>
          ))}
        </View>

        {deleteError ? (
          <Txt variant="footnote" style={{ color: t.color.danger }}>
            {deleteError}
          </Txt>
        ) : null}

        <Button
          label={deleting ? 'Deleting…' : 'Delete my account'}
          variant="danger"
          loading={deleting}
          icon={<Trash2 size={16} color={t.color.white} />}
          onPress={() => {
            Alert.alert(
              'Delete your account?',
              'Everything is removed permanently. This cannot be undone.',
              [
                { text: 'Keep my account', style: 'cancel' },
                { text: 'Delete', style: 'destructive', onPress: () => void confirmDelete() },
              ],
            );
          }}
        />
        <Button
          label="Email support instead"
          variant="ghost"
          icon={<Mail size={16} color={t.color.content} />}
          onPress={() => {
            void Linking.openURL(
              `mailto:${SUPPORT_EMAIL}?subject=Delete my account&body=Please delete the account for ${profile?.email ?? ''}.`
            );
            deleteSheet.current?.close();
          }}
        />
      </Sheet>
    </View>
  );
}

/** Why people leave. Kept short: a long list gets skipped entirely. */
const DELETE_REASONS: { code: string; label: string }[] = [
  { code: 'not_useful', label: "It wasn't useful for me" },
  { code: 'privacy', label: 'Privacy concerns' },
  { code: 'duplicate', label: 'I have another account' },
  { code: 'found_alternative', label: 'I found another platform' },
  { code: 'bad_experience', label: 'I had a bad experience' },
  { code: 'other', label: 'Something else' },
];
