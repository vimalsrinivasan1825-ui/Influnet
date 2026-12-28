/**
 * Normalises /api/conversations into the shape the screens actually render.
 *
 * The route returns Supabase rows as-is: an embedded `participants` array and
 * an embedded `messages` array capped at the newest one. It does NOT return
 * `other_user` / `last_message`, even though @influnet/types describes them —
 * that interface is what the client derives, not what the wire carries. The web
 * messages page does this same `find(p => p.user_id !== me)` inline; doing it
 * here keeps mobile's two consumers from drifting apart.
 */

/** A conversation row exactly as /api/conversations sends it. */
export interface RawConversation {
  id: string;
  created_at: string;
  updated_at: string;
  participants?: {
    user_id: string;
    /** `username` is absent on an older server. */
    profile?: { name?: string | null; role?: string | null; username?: string | null } | null;
  }[];
  messages?: {
    id: string;
    body: string;
    created_at: string;
    sender_user_id: string;
  }[];
  /** The caller's own pin state — /api/conversations sets this per row. */
  pinned?: boolean;
}

/** A project that has a conversation attached, from the same response. */
export interface RawConversationProject {
  type: 'project';
  project_id: number;
  title: string;
  /** Absent on an older backend; the chat then counts as live work. */
  status?: string | null;
  conversation_id: string | null;
  partner?: {
    id?: string;
    name?: string | null;
    company_name?: string | null;
    username?: string | null;
    role?: string | null;
  } | null;
  created_at: string;
}

/** Terms on the table in a chat, from the same response. */
export interface RawConversationProposal {
  conversation_id: string;
  from_me: boolean;
  budget: number | null;
}

/** What a chat is about right now: live work, a deal being made, or neither any more. */
export type ChatGroup = 'projects' | 'requests' | 'finished';

export interface ConversationRow {
  id: string;
  updated_at: string;
  otherUserId: string | null;
  role: string | null;
  /** Opens their page; null when they have none. */
  username: string | null;
  /** Best available display name; null when the row carries no participant. */
  name: string | null;
  /** Preview text, or null when nobody has spoken yet. */
  preview: string | null;
  lastMessageAt: string | null;
  /** True when the newest message came from the other person. */
  lastFromThem: boolean;
  /** Title of the project this conversation belongs to, when there is one. */
  projectTitle: string | null;
  group: ChatGroup;
  proposal: { fromMe: boolean; budget: number | null } | null;
  /** The caller has pinned this conversation to the top of the inbox. */
  pinned: boolean;
  /** The other person's account is gone: old messages can be read, nothing can be sent. */
  gone: boolean;
}

export const GONE_NAME = 'Deleted account';

/** Your own name is never shown as if it were somebody else's. */
export const nameFor = (name: string | null, isMe: boolean) => (name && isMe ? `${name} (You)` : name);

/** Where someone's page is, or null when they have none to open. */
/** `name` titles the page while it loads, or when the server will not show the rest. */
export function profileRoute(role?: string | null, username?: string | null, name?: string | null) {
  if (!username) return null;
  const params = name ? { username, name } : { username };
  if (role === 'influencer') return { pathname: '/creator/[username]' as const, params };
  if (role === 'business_owner') return { pathname: '/business/[username]' as const, params };
  return null;
}

const isOver = (p: RawConversationProject) => p.status === 'completed' || p.status === 'cancelled';

/**
 * Fold the raw response into rows, newest activity first.
 *
 * `projects` is used only to enrich — a partner's company name beats a bare
 * profile name, and knowing the project title gives the row a subtitle worth
 * reading. Projects whose conversation hasn't been created yet are skipped;
 * there is nothing to open.
 */
export function toConversationRows(
  conversations: RawConversation[] | undefined,
  projects: RawConversationProject[] | undefined,
  myUserId: string | null | undefined,
  proposals?: RawConversationProposal[]
): ConversationRow[] {
  // Two people can have several projects in one chat. A live one speaks for the
  // chat; otherwise the newest does (they arrive newest first).
  const byConversationId = new Map<string, RawConversationProject>();
  for (const project of projects ?? []) {
    if (!project.conversation_id) continue;
    const held = byConversationId.get(project.conversation_id);
    if (!held || (isOver(held) && !isOver(project))) byConversationId.set(project.conversation_id, project);
  }
  const terms = new Map((proposals ?? []).map((p) => [p.conversation_id, p]));

  const rows = (conversations ?? []).map((conversation) => {
    // With only two people in a conversation, "not me" is the other one. Never
    // fall back to yourself: deleting an account takes it out of its chats, and
    // the chat left behind then read as one with your own name (2026-12-28).
    const people = conversation.participants ?? [];
    const other = people.find((p) => p.user_id !== myUserId);

    const project = byConversationId.get(conversation.id);
    const latest = conversation.messages?.[0];
    const offer = terms.get(conversation.id);
    const live = !!project && !isOver(project);
    const otherUserId = other?.user_id ?? project?.partner?.id ?? null;
    const gone = people.length > 0 && !otherUserId;

    return {
      id: conversation.id,
      updated_at: conversation.updated_at,
      otherUserId,
      role: other?.profile?.role ?? project?.partner?.role ?? null,
      username: other?.profile?.username ?? project?.partner?.username ?? null,
      name: gone
        ? GONE_NAME
        : nameFor(
            project?.partner?.company_name || other?.profile?.name || project?.partner?.name || null,
            !!myUserId && otherUserId === myUserId,
          ),
      preview: latest?.body ?? null,
      lastMessageAt: latest?.created_at ?? null,
      lastFromThem: !!latest && !!myUserId && latest.sender_user_id !== myUserId,
      projectTitle: project?.title ?? null,
      // New terms after a finished project are a deal being made again.
      group: (live ? 'projects' : offer || !project ? 'requests' : 'finished') as ChatGroup,
      proposal: offer ? { fromMe: offer.from_me, budget: offer.budget } : null,
      pinned: !!conversation.pinned,
      gone,
    };
  });

  // Pinned first, then newest activity within each group.
  return rows.sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return (
      new Date(b.lastMessageAt ?? b.updated_at).getTime() -
      new Date(a.lastMessageAt ?? a.updated_at).getTime()
    );
  });
}
