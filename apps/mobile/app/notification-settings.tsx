/**
 * Which notifications reach this person. Project, message and payment alerts are
 * not here on purpose: switching those off would break the product, not quieten it.
 */
import { useCallback, useState } from 'react';
import { Alert, Linking, Platform } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { Bell, Clock, Lightbulb, Megaphone, Tag, VolumeX } from 'lucide-react-native';
import { endpoints } from '@/lib/api';
import { getPushOsStatus, pushSoundOn, syncPushToken } from '@/lib/push';
import { useSession } from '@/lib/session';
import { useFetch } from '@/lib/use-fetch';
import { ScreenScroll, SETTING_TINT, SettingsGroup, SettingsRow, SettingsToggle } from '@/components/ui';

type Prefs = Record<string, { push: boolean; email: boolean }>;

/** What admin broadcasts may send (migration 157). */
const FROM_US = [
  { key: 'announcements', title: 'Announcements', hint: 'New features and changes', icon: Megaphone, tint: SETTING_TINT.blue },
  { key: 'promotions', title: 'Offers', hint: 'Discounts and Pro offers', icon: Tag, tint: SETTING_TINT.pink },
  { key: 'tips', title: 'Tips and guides', hint: 'Get more out of Influnet', icon: Lightbulb, tint: SETTING_TINT.gold },
] as const;

const failed = (error: string | null) => {
  Alert.alert('Could not save', error ?? 'Please try again.');
  return false;
};

export default function NotificationSettingsScreen() {
  const profile = useSession((s) => s.profile);
  const { data, loading, setData } = useFetch<{ preferences: Prefs }>(
    () => endpoints.notificationPreferences<{ preferences: Prefs }>(),
    { cacheKey: 'notification-prefs' },
  );

  /** This phone's own permission. Read again on return, as it is changed in the phone's Settings. */
  const [push, setPush] = useState<'undetermined' | 'granted' | 'denied' | null>(null);
  const [silent, setSilent] = useState(false);
  useFocusEffect(
    useCallback(() => {
      void getPushOsStatus().then(setPush);
      void pushSoundOn().then((on) => setSilent(!on));
    }, []),
  );
  async function onPush() {
    // Once refused, the phone will not ask again: only its own Settings can change it.
    if (push !== 'undetermined') return void Linking.openSettings();
    await syncPushToken({ prompt: true });
    setPush(await getPushOsStatus());
  }

  async function saveReminders(on: boolean) {
    const res = await endpoints.updateProfile({ nudges_opt_out: !on });
    if (!res.ok) return failed(res.error);
    useSession.setState((s) => ({ profile: s.profile ? { ...s.profile, nudges_opt_out: !on } : null }));
    return true;
  }

  async function savePref(category: (typeof FROM_US)[number]['key'], on: boolean) {
    const res = await endpoints.setNotificationPreference({ category, push: on });
    if (!res.ok) return failed(res.error);
    setData((prev) => ({ preferences: { ...prev?.preferences, [category]: { email: true, ...prev?.preferences[category], push: on } } }));
    return true;
  }

  return (
    <ScreenScroll>
      <SettingsGroup footer="Reminders cover unread messages, projects waiting on you and new campaigns.">
        {Platform.OS !== 'web' ? (
          <SettingsRow
            icon={Bell}
            tint={SETTING_TINT.red}
            title="Push notifications"
            value={push === null ? null : push === 'granted' ? 'On' : push === 'denied' ? 'Off' : 'Turn on'}
            onPress={() => void onPush()}
          />
        ) : null}
        {push === 'granted' && silent ? (
          <SettingsRow
            icon={VolumeX}
            tint={SETTING_TINT.red}
            title="Notification sound"
            hint="Turned off in your phone’s settings"
            value="Off"
            onPress={() => void Linking.openSettings()}
          />
        ) : null}
        <SettingsToggle icon={Clock} tint={SETTING_TINT.orange} title="Reminders" hint="When you’re away" value={!profile?.nudges_opt_out} onSave={saveReminders} />
      </SettingsGroup>

      <SettingsGroup title="From Influnet" footer="Messages, project updates and payment alerts always come through.">
        {FROM_US.map((p) => (
          <SettingsToggle
            key={p.key}
            icon={p.icon}
            tint={p.tint}
            title={p.title}
            hint={p.hint}
            disabled={loading && !data}
            value={data?.preferences[p.key]?.push ?? true}
            onSave={(on) => savePref(p.key, on)}
          />
        ))}
      </SettingsGroup>
    </ScreenScroll>
  );
}
