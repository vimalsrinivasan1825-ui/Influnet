import { NextResponse } from 'next/server';
import { withAuth, jsonError } from '@/lib/api';
import { businessCards } from '@/lib/business-cards';
import { repairPreviews } from '@/lib/conversation-previews';
import { listLimit } from '@/lib/paginate';
import { z } from 'zod';

const PostConversationSchema = z.object({
  other_user_id: z.string().uuid(),
});

// Named, not `*`. `mine` is only the "am I in it" filter; `participants` is both
// people. The last message sits on the row itself (migration 220), so nothing
// here reads the messages table or calls Stream.
const CONVERSATION_COLUMNS = `
  id, created_at, last_message_at, last_message_preview, last_message_sender_id,
  mine:conversation_participants!inner(user_id),
  participants:conversation_participants(
    user_id,
    profile:profiles!conversation_participants_user_id_fkey(name, role, creator:influencer_profiles(username))
  )
`;

const PARTNER = 'id, name, role, business:business_profiles(company_name), creator:influencer_profiles(username, niche)';

/** The shape clients have always read: the newest message as a list of one. */
function toRow(c: any, pinned: boolean, brandPage: (id: string) => string | null) {
  return {
    id: c.id,
    created_at: c.created_at,
    updated_at: c.last_message_at,
    // `username` opens that person's page. The page keeps its own rule about who may see it.
    participants: (c.participants ?? []).map((p: any) => {
      if (!p.profile) return p;
      const { creator, ...profile } = p.profile;
      return { ...p, profile: { ...profile, username: creator?.username ?? brandPage(p.user_id) } };
    }),
    messages: c.last_message_sender_id
      ? [{
          id: `last:${c.id}`,
          body: c.last_message_preview ?? '',
          created_at: c.last_message_at,
          sender_user_id: c.last_message_sender_id,
        }]
      : [],
    pinned,
  };
}

/**
 * GET the caller's chats, newest activity first.
 *
 *   ?limit=30     how many (default 200, at most 500). `has_more` says whether
 *                 older ones exist; ask again with a bigger limit to get them.
 *   ?include=<id> also return this chat when it is older than the page, for a
 *                 link that opens it directly. Pinned chats always come.
 *
 * `projects` are the caller's projects, so a chat can be started with a partner.
 * Their `status`, with `proposals`, is what the app groups the chats by.
 */
export async function GET(req: Request) {
  try {
    const auth = await withAuth(req);
    if (!auth.ok) return auth.res;
    const { supabase, user } = auth;

    const params = new URL(req.url).searchParams;
    const limit = listLimit(params.get('limit'));
    const include = z.string().uuid().safeParse(params.get('include'));

    const chats = () => supabase
      .from('conversations')
      .select(CONVERSATION_COLUMNS)
      .eq('mine.user_id', user.id)
      .order('last_message_at', { ascending: false });

    const [page, pins, projectRows, proposalRows] = await Promise.all([
      chats().limit(limit + 1), // one extra row answers "is there more?"
      supabase.from('conversation_pins').select('conversation_id').eq('user_id', user.id),
      supabase
        .from('campaign_projects')
        .select(`
          id, title, status, conversation_id, owner_user_id, counterparty_user_id, created_at,
          owner:profiles!campaign_projects_owner_user_id_fkey(${PARTNER}),
          counterparty:profiles!campaign_projects_counterparty_user_id_fkey(${PARTNER})
        `)
        .or(`owner_user_id.eq.${user.id},counterparty_user_id.eq.${user.id}`)
        // Un-agreed terms are surfaced by the deal card inside the conversation,
        // never as an active project in the sidebar.
        .neq('status', 'pending_acceptance')
        .order('created_at', { ascending: false })
        .limit(500),
      // RLS returns only the caller's own deals.
      supabase
        .from('project_proposals')
        .select('conversation_id, proposed_by, budget')
        .eq('status', 'pending')
        .limit(500),
    ]);
    if (page.error) return jsonError(500, 'Failed to fetch conversations', page.error);
    if (projectRows.error) return jsonError(500, 'Failed to fetch projects', projectRows.error);

    // A pin that cannot be read shows as unpinned; the inbox still opens.
    const pinnedIds = new Set((pins.data ?? []).map((p: any) => p.conversation_id as string));
    const rows: any[] = (page.data ?? []).slice(0, limit);

    // Pinned chats and a linked one belong on screen however old they are.
    const onPage = new Set(rows.map((c) => c.id));
    const missing = [...pinnedIds, ...(include.success ? [include.data] : [])].filter((id) => !onPage.has(id));
    if (missing.length > 0) {
      const { data: older, error } = await chats().in('id', missing);
      if (error) return jsonError(500, 'Failed to fetch conversations', error);
      rows.push(...(older ?? []));
    }

    repairPreviews(user.id, rows);

    // A brand's slug is outside the caller's column grants; everyone here shares a chat with them.
    const brands = await businessCards(
      rows.flatMap((c) => c.participants ?? [])
        .filter((p: any) => p.user_id !== user.id && p.profile?.role === 'business_owner')
        .map((p: any) => p.user_id),
    );

    const projects = (projectRows.data ?? []).map((p: any) => {
      const partner = p.owner_user_id === user.id ? p.counterparty : p.owner;
      const { business, creator, ...person } = partner ?? {};
      return {
        type: 'project',
        project_id: p.id,
        title: p.title,
        status: p.status,
        conversation_id: p.conversation_id,
        partner: {
          ...person,
          ...(person.role === 'business_owner' && business ? { company_name: business.company_name } : {}),
          ...(person.role === 'influencer' && creator ? { username: creator.username, niche: creator.niche } : {}),
        },
        created_at: p.created_at,
      };
    });

    return NextResponse.json({
      conversations: rows.map((c) => toRow(c, pinnedIds.has(c.id), (id) => brands.get(id)?.username ?? null)),
      projects,
      // Terms waiting for an answer. Unreadable means none are marked.
      proposals: (proposalRows.data ?? [])
        .filter((p: any) => p.conversation_id)
        .map((p: any) => ({ conversation_id: p.conversation_id, from_me: p.proposed_by === user.id, budget: p.budget })),
      has_more: (page.data ?? []).length > limit,
    });
  } catch (error: any) {
    return jsonError(500, 'Internal server error', error);
  }
}

export async function POST(req: Request) {
  try {
    const auth = await withAuth(req);
    if (!auth.ok) return auth.res;
    const { supabase, user } = auth;

    let body;
    try {
      body = await req.json();
    } catch (e) {
      return jsonError(400, 'Invalid JSON body');
    }

    const result = PostConversationSchema.safeParse(body);
    if (!result.success) {
      return NextResponse.json({ error: 'Validation failed', details: result.error.format() }, { status: 400 });
    }

    const { other_user_id } = result.data;
    if (other_user_id === user.id) return jsonError(400, 'You can’t message yourself.');

    // Call the RPC function to atomically get or create the conversation
    const { data: convId, error: rpcError } = await supabase.rpc('get_or_create_conversation', {
      user1_id: user.id,
      user2_id: other_user_id
    });

    // A creator cannot open a chat with a brand that has not said yes (migration 233).
    if (rpcError?.message?.includes('not_connected')) {
      return jsonError(403, 'You can message this brand once it accepts your pitch or you accept its request.');
    }
    if (rpcError || !convId) {
      return jsonError(500, 'Failed to create conversation', rpcError);
    }

    return NextResponse.json({ conversation: { id: convId } });
  } catch (error: any) {
    return jsonError(500, 'Internal server error', error);
  }
}
