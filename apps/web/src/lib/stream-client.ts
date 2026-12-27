/**
 * The browser's one chat connection, shared by the dashboard shell (unread
 * badge) and the Messages page.
 *
 * `openChat(userId)` returns a client that can be used straight away: it knows
 * who is signed in before the token or the socket has arrived, so saved chats
 * can be shown on it and messages written into it. `ready` resolves once the
 * socket is up. A connection that fails is tried again by itself, sooner when
 * the browser says it is back online.
 */
import { StreamChat, type Channel, type ChannelAPIResponse } from 'stream-chat';
import { create } from 'zustand';
import { fetchStreamToken } from '@/lib/stream-token';

const KEY = process.env.NEXT_PUBLIC_STREAM_API_KEY;
const RETRY_MS = [2_000, 5_000, 10_000, 20_000, 30_000];
/** Messages kept per chat, on the device and in the first look at the server. */
export const KEPT_MESSAGES = 30;
/** The most Stream returns for one look. */
const CHATS_PER_LOOK = 30;

export const useChatConnection = create<{ status: 'connecting' | 'online' | 'offline' }>(() => ({ status: 'connecting' }));
const setStatus = (status: 'connecting' | 'online' | 'offline') => useChatConnection.setState({ status });

interface Open {
  userId: string;
  client: StreamChat;
  ready: Promise<void>;
}
let current: Open | null = null;
let queue: Promise<unknown> = Promise.resolve();

export function openChat(userId: string): Promise<Open | null> {
  const key = KEY;
  if (!key) return Promise.resolve(null);
  // One at a time: two callers on the same page load must not both connect.
  const next = queue.then(async () => {
    if (current?.userId === userId && current.client.userID === userId) return current;
    const client = StreamChat.getInstance(key, { persistUserOnConnectionFailure: true });
    if (client.userID) await client.disconnectUser().catch(() => {});
    setStatus('connecting');
    client.on('connection.changed', (e) => setStatus(e.online ? 'online' : 'offline'));
    // Given as a function, so the client knows its user now and asks for the
    // token itself, again after a failure.
    const first = client.connectUser({ id: userId }, async () => {
      const res = await fetchStreamToken(userId);
      if (!res.ok || !res.data?.token) throw new Error(res.error || 'No chat token');
      return res.data.token;
    });
    current = { userId, client, ready: connected(client, userId, first) };
    return current;
  });
  queue = next.catch(() => {});
  return next;
}

async function connected(client: StreamChat, userId: string, first: Promise<unknown>): Promise<void> {
  let attempt = first;
  for (let i = 0; ; i++) {
    try {
      await attempt;
      setStatus('online');
      return;
    } catch {
      // Signed out, or someone else signed in, while this was waiting.
      if (client.userID !== userId) return new Promise(() => {});
      setStatus('offline');
      await pause(RETRY_MS[Math.min(i, RETRY_MS.length - 1)]);
      if (client.userID !== userId) return new Promise(() => {});
      attempt = Promise.resolve(client.openConnection());
    }
  }
}

function pause(ms: number) {
  return new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer);
      window.removeEventListener('online', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    window.addEventListener('online', done);
  });
}

export const channelName = (conversationId: string) => `conv_${conversationId}`;

/** The chat, if this browser already holds it: from a saved copy or from the server. */
export function heldChannel(client: StreamChat, conversationId: string): Channel | null {
  const channel = client.activeChannels[`messaging:${channelName(conversationId)}`];
  return channel?.initialized && !channel.disconnected ? channel : null;
}

/** What is saved for one chat: the shape the server answers in, so it can be put back the same way. */
export function savedForm(channel: Channel) {
  return {
    channel: channel.data,
    messages: channel.state.latestMessages
      .filter((m) => m.status === 'received' || !m.status)
      .slice(-KEPT_MESSAGES)
      .map((m) => ({ ...m, status: undefined, error: undefined })),
    members: Object.values(channel.state.members),
    membership: channel.state.membership,
    read: Object.values(channel.state.read),
    pinned_messages: [],
    watcher_count: 0,
  };
}

export function restoreChannels(client: StreamChat, saved: Iterable<unknown>) {
  for (const one of saved) {
    const s = one as ChannelAPIResponse;
    if (!s?.channel?.id || !Array.isArray(s.messages)) continue;
    // What the server already told us in this visit is newer than the saved copy.
    if (client.activeChannels[`messaging:${s.channel.id}`]?.initialized) continue;
    try {
      client.hydrateActiveChannels([s], {}, { message_limit: Math.max(1, s.messages.length) });
    } catch {
      /* saved by an older version: the server's copy will do */
    }
  }
}

/** The most recent chats in one request, each then live. */
export function loadRecentChannels(client: StreamChat): Promise<Channel[]> {
  return client.queryChannels(
    { type: 'messaging', members: { $in: [client.userID!] } },
    [{ last_message_at: -1 }],
    { watch: true, state: true, presence: true, limit: CHATS_PER_LOOK, message_limit: KEPT_MESSAGES },
  );
}

/**
 * After the server's copy arrives for a chat that is on screen from a saved
 * one: move to the newest messages and tell the screen to redraw.
 */
export async function settleChannel(channel: Channel) {
  if (channel.state.messages !== channel.state.latestMessages) {
    await channel.state.loadMessageIntoState('latest');
  }
  channel.getClient().dispatchEvent({ type: 'connection.recovered' });
}
