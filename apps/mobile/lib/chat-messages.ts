/**
 * What a conversation is made of on the phone, and how its sources are put
 * together. No React and no network here.
 *
 * Postgres holds the pre-Stream history and Stream everything since, so both
 * become one shape. A message written here is in the list before it is sent:
 * it carries its own id, and the same id is what the server stores, so a retry
 * can never post it twice.
 */
import type { LocalMessage, MessageResponse, ReactionResponse } from 'stream-chat';
import type { Message } from '@influnet/types';

/** Stream hands back slightly different message types by call site. */
export type StreamMessage = MessageResponse | LocalMessage;

export interface ChatAttachment {
  /** `link` is the card with a page's picture and title. */
  type: 'image' | 'file' | 'link';
  image_url?: string;
  asset_url?: string;
  title?: string;
  text?: string;
  link_url?: string;
  file_size?: number;
  mime_type?: string;
}

/** A photo or document chosen on this phone and not uploaded yet. */
export interface OutgoingFile {
  uri: string;
  name: string;
  mime: string;
  size?: number;
  image: boolean;
}

export interface ChatReaction {
  type: string;
  count: number;
  mine: boolean;
}

export interface QuotedMessage {
  id: string;
  body: string;
  sender_user_id: string;
  /** Answers something Stream does not hold (the request card, old history): the words travel with the reply. */
  copied?: boolean;
}

export interface ChatMessage {
  id: string;
  body: string;
  sender_user_id: string;
  created_at: string;
  deleted: boolean;
  edited?: boolean;
  attachments: ChatAttachment[];
  reactions: ChatReaction[];
  quoted: QuotedMessage | null;
  /** Only on a message from this phone that the server has not confirmed. */
  status?: 'sending' | 'failed';
  files?: OutgoingFile[];
}

export function fromPostgres(m: Message): ChatMessage {
  return {
    id: m.id,
    body: m.body,
    sender_user_id: m.sender_user_id,
    created_at: m.created_at,
    deleted: !!m.deleted,
    attachments: [],
    reactions: [],
    quoted: null,
  };
}

/** Reaction counts + who reacted, folded into one list the bubble can map over. */
function reactionsFromStream(m: StreamMessage): ChatReaction[] {
  const counts = (m.reaction_counts ?? {}) as Record<string, number>;
  const mine = new Set(((m.own_reactions ?? []) as ReactionResponse[]).map((r) => r.type));
  return Object.entries(counts)
    .filter(([, count]) => count > 0)
    .map(([type, count]) => ({ type, count, mine: mine.has(type) }));
}

type RawAttachment = {
  type?: string;
  image_url?: string;
  thumb_url?: string;
  asset_url?: string;
  title?: string;
  title_link?: string;
  og_scrape_url?: string;
  text?: string;
  file_size?: number;
  mime_type?: string;
};

function fromAttachment(a: RawAttachment): ChatAttachment | null {
  // A link's card also says "image", so it has to be recognised first.
  const link = a.og_scrape_url ?? a.title_link;
  if (link) return { type: 'link', link_url: link, image_url: a.image_url ?? a.thumb_url, title: a.title, text: a.text };
  if (a.type === 'image') return a.image_url ? { type: 'image', image_url: a.image_url } : null;
  // Files, videos and voice notes: all open from their address.
  if (!a.asset_url) return null;
  const title = a.title || (a.type === 'video' ? 'Video' : a.type === 'audio' || a.type === 'voiceRecording' ? 'Audio' : undefined);
  return { type: 'file', asset_url: a.asset_url, title, file_size: a.file_size, mime_type: a.mime_type };
}

export function fromStream(m: StreamMessage): ChatMessage {
  const at = m.created_at;
  const quoted = m.quoted_message;
  const copied = (m as { copied_quote?: { body?: string; sender_user_id?: string } }).copied_quote;
  return {
    id: m.id,
    body: m.text ?? '',
    sender_user_id: m.user?.id ?? '',
    created_at: at instanceof Date ? at.toISOString() : (at ?? new Date().toISOString()),
    deleted: !!m.deleted_at || m.type === 'deleted',
    edited: !!(m as { message_text_updated_at?: unknown }).message_text_updated_at,
    attachments: ((m.attachments ?? []) as RawAttachment[]).map(fromAttachment).filter((a): a is ChatAttachment => !!a),
    reactions: reactionsFromStream(m),
    quoted: quoted ? { id: quoted.id, body: quoted.text ?? '', sender_user_id: quoted.user?.id ?? '' }
      : copied?.body ? { id: '', body: copied.body, sender_user_id: copied.sender_user_id ?? '', copied: true } : null,
  };
}

/**
 * The same message in Stream as a copy from our own table. The copy has its own
 * id and cannot take a reaction, so who, what and when have to match.
 */
export function twinOf(m: ChatMessage, live: ChatMessage[]): ChatMessage | null {
  const at = Date.parse(m.created_at);
  return live.find((x) => !x.status && x.sender_user_id === m.sender_user_id && x.body === m.body && Math.abs(Date.parse(x.created_at) - at) < 60_000) ?? null;
}

/** An id of our own: Stream keeps it, so the sent copy and this one are the same message. */
export function newMessageId(me: string): string {
  return `${me}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}

const byTime = (a: ChatMessage, b: ChatMessage) => Date.parse(a.created_at) - Date.parse(b.created_at);

/** Put one message in: replaces the copy with the same id, else goes at its time. */
export function withMessage(list: ChatMessage[], m: ChatMessage): ChatMessage[] {
  const i = list.findIndex((x) => x.id === m.id);
  if (i >= 0) return list.map((x, n) => (n === i ? m : x));
  return [...list, m];
}

/**
 * The server's newest page laid over what is on screen.
 *
 * Unsent messages always stay. Older ones already shown stay only when the page
 * reaches back to them; if it does not, messages are missing in between and the
 * page alone is the truth.
 */
export function withLatestPage(shown: ChatMessage[], page: ChatMessage[]): ChatMessage[] {
  const got = new Set(page.map((m) => m.id));
  const unsent = shown.filter((m) => m.status && !got.has(m.id));
  if (!page.length) return unsent;
  const start = Math.min(...page.map((m) => Date.parse(m.created_at)));
  const joins = shown.some((m) => got.has(m.id));
  const older = joins ? shown.filter((m) => !m.status && !got.has(m.id) && Date.parse(m.created_at) < start) : [];
  return [...older, ...page, ...unsent];
}

/**
 * Legacy history then live messages, in time order.
 *
 * They DO overlap: the webhook in apps/web/src/app/api/stream/webhook/route.ts
 * mirrors every Stream message into the same `messages` table under a FRESH
 * uuid, so id-based dedup can never catch the mirrored twin. Stream owns
 * everything from its own oldest message onward; Postgres rows are kept only
 * from strictly before that point. A 60s margin absorbs clock skew between the
 * two. When nothing confirmed is live the legacy thread still renders in full.
 *
 * Messages still being sent go last whatever this phone's clock says.
 */
export function mergeMessages(legacy: ChatMessage[], live: ChatMessage[]): ChatMessage[] {
  const sent = live.filter((m) => !m.status);
  const cutoff = sent.length ? Math.min(...sent.map((m) => Date.parse(m.created_at))) - 60_000 : Infinity;
  const byId = new Map<string, ChatMessage>();
  for (const m of legacy) if (Date.parse(m.created_at) < cutoff) byId.set(m.id, m);
  for (const m of sent) byId.set(m.id, m);
  return [...[...byId.values()].sort(byTime), ...live.filter((m) => m.status)];
}
