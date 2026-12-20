/**
 * Shoot reminders — the phone rings by itself at the scheduled time.
 *
 * The reminder rows live on the server (so they follow the user to a new
 * phone), but the alarm is a LOCAL notification scheduled on the device. That
 * is deliberate: it fires with no signal, with the app closed, and needs no
 * server job that could be late. After any change — and whenever the app
 * opens — `syncShootReminders` makes the phone's schedule match the list.
 *
 * Sound: the system default notification sound, on a MAX-importance channel
 * with a long vibration (heads-up popup, rings through the lock screen). A
 * custom alarm tone is a native asset and needs a new store build.
 */
import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { logger } from './logger';

export interface ShootReminder {
  id: string;
  title: string;
  note: string | null;
  location: string | null;
  remind_at: string;
  project_id: number | null;
  personal_project_id: string | null;
  done: boolean;
}

const CHANNEL = 'shoot-reminders';
const prefix = (id: string) => `shoot-${id}`;

async function ensureChannel() {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync(CHANNEL, {
    name: 'Shooting reminders',
    importance: Notifications.AndroidImportance.MAX,
    sound: 'default',
    vibrationPattern: [0, 600, 300, 600, 300, 600],
    enableVibrate: true,
    lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
  });
}

/** Ask for notification permission (the user just set a reminder, so asking is in context). */
export async function ensureReminderPermission(): Promise<boolean> {
  const cur = await Notifications.getPermissionsAsync();
  if (cur.status === 'granted') return true;
  const req = await Notifications.requestPermissionsAsync();
  return req.status === 'granted';
}

export async function scheduleShootReminder(r: ShootReminder): Promise<void> {
  const when = new Date(r.remind_at);
  await Notifications.cancelScheduledNotificationAsync(prefix(r.id)).catch(() => {});
  if (r.done || !(when.getTime() > Date.now() + 1000)) return;
  await ensureChannel();
  await Notifications.scheduleNotificationAsync({
    identifier: prefix(r.id),
    content: {
      title: `Shoot reminder: ${r.title}`,
      body: [r.location, r.note].filter(Boolean).join(' · ') || 'Time to get ready.',
      sound: 'default',
      priority: Notifications.AndroidNotificationPriority.MAX,
      data: { kind: 'shoot-reminder', id: r.id, url: '/reminders' },
      // iOS: break through Focus modes like an alarm would.
      ...(Platform.OS === 'ios' ? ({ interruptionLevel: 'timeSensitive' } as object) : {}),
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DATE,
      date: when,
      channelId: CHANNEL,
    },
  });
}

export async function cancelShootReminder(id: string): Promise<void> {
  await Notifications.cancelScheduledNotificationAsync(prefix(id)).catch(() => {});
}

/** Make the phone's schedule exactly match `list`. */
export async function syncShootReminders(list: ShootReminder[]): Promise<void> {
  try {
    const perm = await Notifications.getPermissionsAsync();
    if (perm.status !== 'granted') return;
    const wanted = new Set(list.filter((r) => !r.done).map((r) => prefix(r.id)));
    const scheduled = await Notifications.getAllScheduledNotificationsAsync();
    for (const n of scheduled) {
      if (n.identifier.startsWith('shoot-') && !wanted.has(n.identifier)) {
        await Notifications.cancelScheduledNotificationAsync(n.identifier);
      }
    }
    for (const r of list) await scheduleShootReminder(r);
  } catch (err) {
    logger.warn('[reminders] sync failed', { err });
  }
}
