import type { SupabaseClient } from '@supabase/supabase-js';
import { flagFresh, vendorEnabled } from '../feature-flags';
import { deliverEmail, emailSettings, recordSkip } from './policy';
import type { EmailCategory, TemplateId } from './templates';

/**
 * Email is the second channel. The notification and the push go first; activity
 * mail waits here and is sent only if the person has not seen it in time.
 * Several waiting items for one person leave as one mail.
 */

/** Sign-in, security and welcome mail, and anything about money, never waits. */
export function canWait(category: EmailCategory): boolean {
  return category !== 'account' && category !== 'payment';
}

export interface QueuedEmail {
  userId: string;
  notificationId: string | null;
  templateId: TemplateId;
  category: EmailCategory;
  data: Record<string, unknown>;
  title: string;
  link: string | null;
  dedupeKey?: string;
}

/**
 * Put a mail in the waiting line. `false` means it could not be queued (delay
 * set to 0, or migration 242 missing) and the caller should send it now.
 */
export async function queueEmail(sb: SupabaseClient, mail: QueuedEmail): Promise<boolean> {
  const { fallbackDelayMinutes } = await emailSettings(sb);
  if (fallbackDelayMinutes <= 0) return false;
  const { error } = await sb.from('email_outbox').insert({
    user_id: mail.userId,
    notification_id: mail.notificationId,
    template: mail.templateId,
    category: mail.category,
    data: mail.data,
    title: mail.title,
    link: mail.link,
    dedupe_key: mail.dedupeKey ?? null,
    send_after: new Date(Date.now() + fallbackDelayMinutes * 60_000).toISOString(),
  });
  if (!error) return true;
  if (error.code === '23505') return true; // already waiting
  console.error('[email] could not queue:', error.message);
  return false;
}

export interface OutboxRow {
  id: number;
  user_id: string;
  template: TemplateId;
  category: EmailCategory;
  data: Record<string, unknown>;
  title: string;
  link: string | null;
  dedupe_key: string | null;
}

export interface FlushResult {
  sent: number;
  seen: number;
  bundled: number;
  held: number;
}

/** The one mail that stands for several waiting ones. */
export function bundle(rows: OutboxRow[]) {
  const titles = rows.map((r) => r.title);
  const listed = titles.slice(0, 5).join(' · ');
  return {
    title: `${rows.length} updates are waiting for you`,
    body: titles.length > 5 ? `${listed} · and ${titles.length - 5} more` : listed,
    link: '/dashboard',
    ctaLabel: 'Open Influnet',
  };
}

export async function flushEmailOutbox(sb: SupabaseClient): Promise<FlushResult> {
  const out: FlushResult = { sent: 0, seen: 0, bundled: 0, held: 0 };
  // Claiming while email is off or Resend is paused would throw the queue away.
  // Read fresh: just after a restart the cached value is only the env fallback.
  if (!(await flagFresh('notify_emails')) || !vendorEnabled('vendor_resend')) return out;

  const { data, error } = await sb.rpc('claim_email_outbox', { p_users: 25 });
  if (error) {
    if (error.code !== 'PGRST202') console.error('[email] outbox claim failed:', error.message);
    return out;
  }
  const rows = (data ?? []) as OutboxRow[];
  if (rows.length === 0) return out;

  const seenRes = await sb.rpc('email_outbox_seen', { p_ids: rows.map((r) => r.id) });
  // Unknown is not "seen": send rather than drop mail on a read error.
  if (seenRes.error) console.error('[email] seen check failed:', seenRes.error.message);
  const seen = new Set(((seenRes.data ?? []) as { id: number }[]).map((r) => Number(r.id)));

  const byUser = new Map<string, OutboxRow[]>();
  for (const row of rows) byUser.set(row.user_id, [...(byUser.get(row.user_id) ?? []), row]);

  for (const [userId, mine] of byUser) {
    const { data: auth } = await sb.auth.admin.getUserById(userId);
    const to = auth?.user?.email ?? null;
    const note = async (row: OutboxRow, reason: string) => {
      if (to) await recordSkip(sb, { userId, to, template: row.template, category: row.category, reason });
    };

    const unseen: OutboxRow[] = [];
    for (const row of mine) {
      if (seen.has(Number(row.id))) {
        out.seen += 1;
        await note(row, 'seen_in_app');
      } else unseen.push(row);
    }

    // Opt-outs are per category, so they are applied before bundling.
    const { data: prefs } = await sb
      .from('email_preferences')
      .select('collab, project, payment, message, marketing')
      .eq('user_id', userId)
      .maybeSingle();
    const wanted: OutboxRow[] = [];
    for (const row of unseen) {
      if ((prefs as Record<string, boolean> | null)?.[row.category] === false) {
        out.held += 1;
        await note(row, 'opted_out');
      } else wanted.push(row);
    }

    if (wanted.length > 0) {
      const one = wanted.length === 1 ? wanted[0] : null;
      const first = Math.min(...wanted.map((r) => Number(r.id)));
      const result = await deliverEmail({
        userId,
        templateId: one ? one.template : 'generic',
        data: one ? one.data : bundle(wanted),
        dedupeKey: one ? (one.dedupe_key ?? `outbox:${first}`) : `bundle:${first}`,
        categoryOverride: (one ?? wanted[0]).category,
      });
      if (result.sent) {
        out.sent += 1;
        if (!one) {
          out.bundled += wanted.length;
          for (const row of wanted.slice(1)) await note(row, 'bundled');
        }
      } else out.held += wanted.length;
    }

    const { error: delErr } = await sb.from('email_outbox').delete().in('id', mine.map((r) => r.id));
    if (delErr) console.error('[email] outbox delete failed:', delErr.message);
  }
  return out;
}
