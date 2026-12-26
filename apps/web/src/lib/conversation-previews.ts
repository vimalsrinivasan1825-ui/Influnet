/**
 * Keeps the last-message preview honest when a Stream webhook goes missing.
 *
 * The Messages list reads the preview from the conversation row (migration 220),
 * which the webhook keeps current. Until then the list asked Stream on every
 * load; now one check per person every ten minutes runs AFTER the reply, so
 * nobody waits for it and a lost webhook is put right by the next visit.
 */
import { after } from 'next/server';
import { captureException } from '@/lib/observability';
import { withBreaker } from '@/lib/circuit-breaker';
import { vendorEnabled } from '@/lib/feature-flags';
import { getStreamClient } from '@/lib/stream';
import { serviceRoleClient } from '@/lib/supabase/service';
import { createTtlCache } from '@/lib/ttl-cache';

/** Shown for a photo, video or file sent without words. */
export const ATTACHMENT_PREVIEW = 'Sent an attachment';
/** Same cut as the database trigger. */
const PREVIEW_CHARS = 200;
/** Stream answers at most 30 channels per query. */
const CHECKED = 30;

const recentlyChecked = createTtlCache<true>({ ttlMs: 10 * 60_000, max: 5000 });

interface PreviewRow { id: string; last_message_at: string }

export function repairPreviews(userId: string, rows: PreviewRow[]) {
  if (rows.length === 0 || !process.env.STREAM_API_KEY || !process.env.STREAM_API_SECRET || !vendorEnabled('vendor_stream')) return;
  after(async () => {
    try {
      await recentlyChecked.get(userId, async () => {
        await withBreaker('stream', () => copyNewerFromStream(rows.slice(0, CHECKED)));
        return true;
      });
    } catch (e) {
      captureException(e, { tags: { step: 'conversation-previews' } });
    }
  });
}

async function copyNewerFromStream(rows: PreviewRow[]) {
  const admin = serviceRoleClient();
  if (!admin) return;
  const known = new Map(rows.map((r) => [`conv_${r.id}`, r]));
  const channels = await getStreamClient().queryChannels(
    { id: { $in: [...known.keys()] } },
    { last_message_at: -1 },
    { message_limit: 1, limit: CHECKED, state: true, watch: false },
  );
  for (const channel of channels) {
    const row = channel.id ? known.get(channel.id) : undefined;
    const message = channel.state.messages.at(-1);
    if (!row || !message?.user?.id || !message.created_at) continue;
    const at = new Date(message.created_at).toISOString();
    if (Date.parse(at) <= Date.parse(row.last_message_at)) continue;
    await savePreview(admin, row.id, { at, senderId: message.user.id, text: message.text });
  }
}

/** Never moves a preview backwards: a newer message may have landed meanwhile. */
export async function savePreview(
  admin: NonNullable<ReturnType<typeof serviceRoleClient>>,
  conversationId: string,
  last: { at: string; senderId: string; text?: string | null },
) {
  const { error } = await admin
    .from('conversations')
    .update({
      last_message_at: last.at,
      last_message_preview: last.text?.slice(0, PREVIEW_CHARS) || ATTACHMENT_PREVIEW,
      last_message_sender_id: last.senderId,
    })
    .eq('id', conversationId)
    .lte('last_message_at', last.at);
  if (error) throw error;
}
