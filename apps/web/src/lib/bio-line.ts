/**
 * "No DMs - Collab via Influnet" in a creator's Instagram bio.
 *
 * Read from a bio some other lookup has already fetched (a follower update, a
 * verification), never with a lookup of its own. Missing means a reminder, at
 * most weekly and four in all (migration 223); it never costs them the badge.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { BIO_LINE, hasBioLine } from '@influnet/core';
import { logger } from '@/lib/logger';
import { notifyUser } from '@/lib/notify';

/**
 * Remind whoever is due: one creator, or everyone. Returns how many were told.
 * Off unless BIO_LINE_REMINDERS_ENABLED is 'true': the Home card and the copy
 * buttons work without it, and phone notifications wait for the owner's word.
 */
export async function sendBioLineReminders(admin: SupabaseClient, userId: string | null = null): Promise<number> {
  if (process.env.BIO_LINE_REMINDERS_ENABLED !== 'true') return 0;
  const { data, error } = await (admin.rpc as any)('claim_bio_line_reminders', { p_user_id: userId });
  if (error) {
    logger.warn('bio-line: could not work out who to remind', { error: error.message });
    return 0;
  }
  let sent = 0;
  for (const id of (data ?? []) as string[]) {
    const ok = await notifyUser({
      userId: id,
      type: 'nudge',
      title: 'Add one line to your Instagram bio',
      body: `"${BIO_LINE}" tells brands where to reach you. Tap to copy it with your link.`,
      link: '/dashboard/settings?show=bio',
      // A job tells many people in a row; one person's own refresh need not wait.
      inline: !userId,
    });
    if (ok) sent += 1;
  }
  return sent;
}

/** Keep what this bio says, and remind them if the line is missing. Never throws. */
export async function noteBioLine(admin: SupabaseClient, userId: string, biography: string | null | undefined): Promise<void> {
  // Null is "the provider did not say", which is not the same as an empty bio.
  if (biography == null) return;
  try {
    const has = hasBioLine(biography);
    const { error } = await admin
      .from('social_snapshots')
      .update({ bio_has_line: has })
      .eq('user_id', userId)
      .eq('platform', 'instagram');
    if (error) {
      logger.warn('bio-line: not saved', { userId, error: error.message });
      return;
    }
    // Found: if it is ever taken out again, the reminders start over.
    if (has) await admin.from('bio_line_reminders').delete().eq('user_id', userId);
    else await sendBioLineReminders(admin, userId);
  } catch (err) {
    logger.warn('bio-line: check failed', { userId, error: String(err) });
  }
}
