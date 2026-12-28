import { NextResponse } from 'next/server';
import { jsonError, withAuth } from '@/lib/api';
import { enforceRateLimit } from '@/lib/rate-limit';
import { readSupportChat, SUPPORT_CATEGORIES, writeSupportMessage } from '@/lib/support-chat';
import { sanitizeContext } from '@/app/api/support/tickets/route';

/**
 * The caller's one conversation with Influnet Support (migration 237).
 *
 * GET answers {messages, unread, solved}; ?read=1 also marks the replies as
 * seen; ?summary=1 answers {last, unread} for the row in Messages.
 */
export async function GET(req: Request) {
  try {
    const auth = await withAuth(req);
    if (!auth.ok) return auth.res;
    const url = new URL(req.url);
    const chat = await readSupportChat(auth.supabase, auth.user.id, { markRead: url.searchParams.get('read') === '1' });
    if (url.searchParams.get('summary') === '1') {
      return NextResponse.json({ last: chat.messages.at(-1) ?? null, unread: chat.unread });
    }
    return NextResponse.json(chat);
  } catch (error) {
    return jsonError(500, 'Could not load the support chat', error);
  }
}

export async function POST(req: Request) {
  try {
    const auth = await withAuth(req);
    if (!auth.ok) return auth.res;
    const { supabase, user } = auth;
    const limited = await enforceRateLimit(req, { bucket: 'support:chat', key: user.id, limit: 40, windowMs: 60 * 60 * 1000 });
    if (limited) return limited;

    const body = (await req.json().catch(() => ({}))) as { message?: unknown; category?: unknown; context?: unknown };
    const message = typeof body.message === 'string' ? body.message.trim() : '';
    if (message.length < 1 || message.length > 5000) return jsonError(400, 'Write a message of up to 5000 characters');
    const category = (SUPPORT_CATEGORIES as readonly unknown[]).includes(body.category) ? (body.category as string) : 'other';

    const { data: me } = await supabase.from('profiles').select('name').eq('id', user.id).maybeSingle();
    const sent = await writeSupportMessage(supabase, { id: user.id, name: me?.name ?? null }, { message, category, context: sanitizeContext(body.context) });
    return NextResponse.json({ message: sent }, { status: 201 });
  } catch (error) {
    return jsonError(500, 'Could not send your message', error);
  }
}
