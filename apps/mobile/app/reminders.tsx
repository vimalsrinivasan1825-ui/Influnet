/**
 * Shooting reminders — upcoming first, each one rings on the phone at its time
 * (see lib/shoot-reminders.ts). Opening this screen also re-syncs the phone's
 * alarms with the list, so a reminder made on another device rings here too.
 */
import { useEffect, useState } from 'react';
import { Alert, Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import { AlarmClock, Check, Plus } from 'lucide-react-native';
import { useTheme } from '@/lib/theme';
import { endpoints } from '@/lib/api';
import { invalidateFetchCache, useFetch } from '@/lib/use-fetch';
import { cancelShootReminder, syncShootReminders, type ShootReminder } from '@/lib/shoot-reminders';
import {
  Button, Card, EmptyState, ErrorState, ScreenScroll, SectionLabel, SegmentedControl,
  SkeletonCard, Txt,
} from '@/components/ui';

function when(iso: string) {
  const d = new Date(iso);
  return `${d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })} · ${d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}`;
}

export default function RemindersScreen() {
  const t = useTheme();
  const router = useRouter();
  const [tab, setTab] = useState<'upcoming' | 'past'>('upcoming');
  const { data, error, loading, refreshing, refresh, revalidate, setData } = useFetch(
    () => endpoints.listReminders<{ reminders: ShootReminder[] }>(),
    { cacheKey: 'reminders' },
  );
  const all = data?.reminders ?? [];

  useEffect(() => {
    if (data) void syncShootReminders(all);
  }, [data]); // eslint-disable-line react-hooks/exhaustive-deps

  const now = Date.now();
  const upcoming = all.filter((r) => !r.done && new Date(r.remind_at).getTime() > now);
  const past = all.filter((r) => !upcoming.includes(r)).reverse();
  const rows = tab === 'upcoming' ? upcoming : past;

  async function markDone(r: ShootReminder) {
    const put = (done: boolean) => setData((d) => d && { ...d, reminders: d.reminders.map((x) => (x.id === r.id ? { ...x, done } : x)) });
    put(!r.done);
    const res = await endpoints.updateReminder(r.id, { done: !r.done });
    if (!res.ok) { put(r.done); Alert.alert('Could not update', res.error ?? 'Try again.'); return; }
    if (!r.done) await cancelShootReminder(r.id);
    revalidate();
  }

  return (
    <ScreenScroll refreshing={refreshing} onRefresh={refresh} centerShort={rows.length === 0}>
      <Button
        label="New shooting reminder"
        icon={<Plus size={18} color={t.color.white} />}
        onPress={() => router.push('/reminder')}
      />
      <SegmentedControl
        segments={[
          { value: 'upcoming', label: 'Upcoming', count: upcoming.length },
          { value: 'past', label: 'Past & done', count: past.length },
        ]}
        value={tab}
        onChange={setTab}
      />
      {loading ? (
        <SkeletonCard />
      ) : error ? (
        <ErrorState message={error} onRetry={refresh} />
      ) : rows.length === 0 ? (
        <EmptyState
          icon={<AlarmClock size={24} color={t.color.brand} />}
          title={tab === 'upcoming' ? 'No reminders set' : 'Nothing here yet'}
          body={tab === 'upcoming' ? 'Set one and your phone will ring at the shoot time.' : ''}
        />
      ) : (
        <View style={{ gap: t.spacing.md }}>
          <SectionLabel>{tab === 'upcoming' ? 'Next up' : 'Earlier'}</SectionLabel>
          {rows.map((r) => (
            <Pressable key={r.id} onPress={() => router.push({ pathname: '/reminder', params: { id: r.id } })}>
            <Card style={{ gap: 6 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <AlarmClock size={16} color={t.color.brand} />
                <Txt variant="callout" style={{ fontWeight: '700', flex: 1 }}>{r.title}</Txt>
                <Button
                  label={r.done ? 'Undo' : 'Done'}
                  variant="secondary" size="md" inline haptic={false}
                  icon={r.done ? undefined : <Check size={14} color={t.color.brand} />}
                  onPress={() => markDone(r)}
                />
              </View>
              <Txt variant="footnote" tone="soft">{when(r.remind_at)}</Txt>
              {r.location ? <Txt variant="footnote" tone="muted">{r.location}</Txt> : null}
            </Card>
            </Pressable>
          ))}
        </View>
      )}
    </ScreenScroll>
  );
}
