import { refuseSuspended } from '@/lib/api';
import { NextRequest, NextResponse } from 'next/server';
import { ensureStreamChannel, ensureStreamUser } from '@/lib/stream';
import { logger } from '@/lib/logger';

export async function POST(req: NextRequest) {
  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return NextResponse.json({ error: 'Missing Authorization header' }, { status: 401 });
    }

    const { createClient } = await import('@supabase/supabase-js');
    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: authHeader } } }
    );

    const { data: { user }, error: authError } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const refused = await refuseSuspended(req, user.id);
    if (refused) return refused;

    const { conversationId, otherUserId } = await req.json();

    if (!conversationId || !otherUserId) {
      return NextResponse.json({ error: 'Missing conversationId or otherUserId' }, { status: 400 });
    }

    // Query conversation_participants for conversationId
    const { data: participants, error: partError } = await supabase
      .from('conversation_participants')
      .select('user_id')
      .eq('conversation_id', conversationId);

    if (partError || !participants) {
      return NextResponse.json({ error: 'Conversation not found' }, { status: 404 });
    }

    const participantIds = participants.map(p => p.user_id);

    // Require the caller's user.id to be a participant -> else 403.
    if (!participantIds.includes(user.id)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    // Require otherUserId to be a participant -> else 400.
    if (!participantIds.includes(otherUserId)) {
      return NextResponse.json({ error: 'otherUserId is not a participant' }, { status: 400 });
    }

    // Register BOTH members in Stream under their real names, so message
    // avatars and sender labels read correctly for either side.
    const { data: profs } = await supabase
      .from('profiles')
      .select('id, name')
      .in('id', [user.id, otherUserId]);

    const nameOf = (id: string) =>
      (profs as { id: string; name?: string }[] | null)?.find((p) => p.id === id)?.name || null;

    await Promise.all([
      ensureStreamUser(user.id, nameOf(user.id)),
      ensureStreamUser(otherUserId, nameOf(otherUserId)),
    ]);

    // Deliberately NO channel name. A channel has one name shared by both
    // members, so naming it after "the other person" made whoever opened it
    // last overwrite it — and the other party then saw their own name in the
    // header. The header is rendered per-viewer from our own data instead.
    await ensureStreamChannel(conversationId, [user.id, otherUserId]);

    return NextResponse.json({ success: true, channelId: `conv_${conversationId}` });
  } catch (err) {
    // Through the logger: printed whole, a Stream error shows our Stream token.
    logger.error('[Stream Channel] failed', { err });
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
