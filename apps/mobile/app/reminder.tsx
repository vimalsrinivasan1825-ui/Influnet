/** Add or edit a shooting reminder. `?id=` edits; `?project=` / `?own=` pre-link a project. */
import { useEffect, useState } from 'react';
import { Alert } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { endpoints } from '@/lib/api';
import { invalidateFetchCache } from '@/lib/use-fetch';
import {
  cancelShootReminder, ensureReminderPermission, scheduleShootReminder, type ShootReminder,
} from '@/lib/shoot-reminders';
import { DateField } from '@/components/date-field';
import { TimeField } from '@/components/time-field';
import { Button, Field, ScreenScroll, Txt } from '@/components/ui';

const pad = (n: number) => String(n).padStart(2, '0');
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

export default function ReminderScreen() {
  const router = useRouter();
  const { id, project, own } = useLocalSearchParams<{ id?: string; project?: string; own?: string }>();
  const [title, setTitle] = useState('');
  const [location, setLocation] = useState('');
  const [note, setNote] = useState('');
  const [date, setDate] = useState(today());
  const [time, setTime] = useState('09:00');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    endpoints.listReminders<{ reminders: ShootReminder[] }>().then((res) => {
      const r = res.data?.reminders.find((x) => x.id === id);
      if (!r) return;
      const d = new Date(r.remind_at);
      setTitle(r.title); setLocation(r.location ?? ''); setNote(r.note ?? '');
      setDate(`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`);
      setTime(`${pad(d.getHours())}:${pad(d.getMinutes())}`);
    });
  }, [id]);

  async function save() {
    if (!title.trim()) { setError('Give the reminder a title.'); return; }
    const when = new Date(`${date}T${time}:00`);
    if (!(when.getTime() > Date.now())) { setError('Pick a time in the future.'); return; }
    setBusy(true); setError(null);

    const granted = await ensureReminderPermission();
    const body = {
      title, location, note,
      remind_at: when.toISOString(),
      ...(project ? { project_id: Number(project) } : {}),
      ...(own ? { personal_project_id: own } : {}),
    };
    const res = id
      ? await endpoints.updateReminder<{ reminder: ShootReminder }>(id, body)
      : await endpoints.createReminder<{ reminder: ShootReminder }>(body);
    setBusy(false);
    if (!res.ok || !res.data) { setError(res.error ?? 'Could not save.'); return; }

    if (granted) await scheduleShootReminder(res.data.reminder);
    else Alert.alert('Notifications are off', 'The reminder is saved, but the phone cannot ring until you allow notifications for Influnet in Settings.');
    invalidateFetchCache('reminders');
    router.back();
  }

  function remove() {
    Alert.alert('Delete this reminder?', '', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete', style: 'destructive',
        onPress: async () => {
          const res = await endpoints.deleteReminder(id!);
          if (!res.ok) { setError(res.error ?? 'Could not delete.'); return; }
          await cancelShootReminder(id!);
          invalidateFetchCache('reminders');
          router.back();
        },
      },
    ]);
  }

  return (
    <ScreenScroll>
      <Field label="What's the shoot?" value={title} onChangeText={setTitle} autoCapitalize="sentences" />
      <DateField label="Date" value={date} onChange={setDate} />
      <TimeField label="Rings at" value={time} onChange={setTime} />
      <Field label="Location (optional)" value={location} onChangeText={setLocation} />
      <Field label="Note (optional)" value={note} onChangeText={setNote} multiline />
      {error ? <Txt variant="footnote" tone="danger">{error}</Txt> : null}
      <Button label={id ? 'Save changes' : 'Set reminder'} onPress={save} loading={busy} />
      {id ? <Button label="Delete reminder" variant="secondary" onPress={remove} /> : null}
    </ScreenScroll>
  );
}
