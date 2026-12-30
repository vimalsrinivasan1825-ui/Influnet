/**
 * Creators who signed up while Instagram checks were down (migration 238).
 *
 * Their handle is saved but unproven, exactly like any handle nobody has
 * verified, so brands do not see it as theirs. Once checks work again we remind
 * them: the next daily run, then every 3 days, six in all, until it is proven or
 * the signup is 21 days old. Who is due is decided in SQL (251), which also
 * keeps to one push a day.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { fetchInstagramProfile } from '@/lib/instagram';
import { logger } from '@/lib/logger';
import { notifyUser } from '@/lib/notify';
import { serviceRoleClient } from '@/lib/supabase/service';

/** Never throws: a signup must not fail over a reminder. */
export async function rememberVerifyLater(userId: string): Promise<void> {
  try {
    const admin = serviceRoleClient();
    if (!admin) return;
    const { error } = await admin
      .from('instagram_verify_later')
      .upsert({ user_id: userId }, { onConflict: 'user_id', ignoreDuplicates: true });
    if (error) logger.error('verify-later: not saved', { userId, error: error.message });
  } catch (err) {
    logger.error('verify-later: not saved', { userId, error: String(err) });
  }
}

/** One real lookup. Sending someone to a check that is still down wastes them. */
async function checksWork(): Promise<boolean> {
  try {
    return !!(await fetchInstagramProfile('instagram'));
  } catch {
    return false;
  }
}

export async function sendVerifyLaterReminders(
  admin: SupabaseClient,
  limit = 25,
): Promise<{ due: number; sent: number; skipped?: string }> {
  const due = await (admin.rpc as any)('instagram_verify_later_due');
  if (due.error) {
    logger.error('verify-later: could not count who is due', { error: due.error.message });
    return { due: 0, sent: 0, skipped: 'error' };
  }
  const count = Number(due.data ?? 0);
  if (!count) return { due: 0, sent: 0 };
  if (!(await checksWork())) return { due: count, sent: 0, skipped: 'instagram checks are down' };

  const { data, error } = await (admin.rpc as any)('claim_instagram_verify_later', { p_limit: limit });
  if (error) {
    logger.error('verify-later: could not claim reminders', { error: error.message });
    return { due: count, sent: 0, skipped: 'error' };
  }
  let sent = 0;
  for (const id of (data ?? []) as string[]) {
    const ok = await notifyUser({
      userId: id,
      type: 'nudge',
      title: 'Instagram checks are working again',
      body: 'Add your Influnet link to your Instagram and verify it, so brands can see your account.',
      link: '/dashboard/verification',
      inline: true,
    });
    if (ok) sent += 1;
  }
  return { due: count, sent };
}
