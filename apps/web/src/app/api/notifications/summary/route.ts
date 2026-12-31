import { NextResponse } from 'next/server';
import { COUNTED_ELSEWHERE } from '@influnet/core';
import { withAuth, jsonError } from '@/lib/api';
import { logger } from '@/lib/logger';

export async function GET(req: Request) {
  const auth = await withAuth(req);
  if (!auth.ok) return auth.res;
  const { supabase, user } = auth;

  try {
    // Every open app asks for this each minute, so it is one database call
    // (get_notification_counts, migration 214) alongside one Stream call.
    const [countsRes, streamUnread] = await Promise.all([
      (supabase.rpc as any)('get_notification_counts', { p_counted_elsewhere: [...COUNTED_ELSEWHERE] }),
      streamUnreadCount(user.id),
    ]);
    if (countsRes.error) throw countsRes.error; // never a silent 0
    const counts = countsRes.data as {
      unread: number;
      updates: number;
      messages: number;
      requests_received: number;
      requests_sent: number;
    };

    return NextResponse.json({
      unread_notifications_count: counts.unread,
      // The same, without the types the inbox counts separately.
      unread_updates_count: counts.updates,
      /**
       * Fall back to notification rows ONLY when Stream could not answer (null),
       * never when it answered 0: once someone reads a chat, Stream correctly
       * says 0 while their `type: 'message'` rows are still unread, and the badge
       * would stay lit on an already-read conversation.
       */
      unread_messages_count: streamUnread ?? counts.messages,
      // Pending requests a business SENT, or a creator RECEIVED.
      pending_requests_count:
        auth.role === 'business_owner' ? counts.requests_sent
        : auth.role === 'influencer' ? counts.requests_received
        : 0,
    });
  } catch (error) {
    return jsonError(500, 'Failed to fetch summary', error);
  }
}

/**
 * Unread chat messages, or null when Stream could not answer.
 *
 * This MUST use getUnreadCount(), not queryUsers(). `total_unread_count` is only
 * populated for the *connected* user on a client-side connection — a server-side
 * queryUsers() returns the field as 0 for everyone, always, so the messages
 * badge never appeared.
 */
async function streamUnreadCount(userId: string): Promise<number | null> {
  if (!process.env.NEXT_PUBLIC_STREAM_API_KEY || !process.env.STREAM_API_SECRET) return null;
  try {
    const { getStreamClient } = await import('@/lib/stream');
    const counts = await getStreamClient().getUnreadCount(userId);
    return counts.total_unread_count ?? 0;
  } catch (streamErr) {
    // A Stream outage costs the badge, not the endpoint — but log it, because
    // silence here previously looked identical to "you have no messages". Only
    // the message: the whole error holds our Stream token, and someone who has
    // never opened chat gets here on every check.
    logger.warn('[notifications/summary] Stream unread lookup failed', {
      error: streamErr instanceof Error ? streamErr.message : 'unknown error',
    });
    return null;
  }
}
