/** The alarm rings on the phone the app is on; the browser only edits the list. */
import type { ShootReminder } from './shoot-reminders';

export type { ShootReminder };
export async function ensureReminderPermission(): Promise<boolean> { return true; }
export async function scheduleShootReminder(_r: ShootReminder): Promise<void> {}
export async function cancelShootReminder(_id: string): Promise<void> {}
export async function syncShootReminders(_list: ShootReminder[]): Promise<void> {}
