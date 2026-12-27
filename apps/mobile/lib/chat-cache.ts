/**
 * Conversations kept on the phone, so one opens on its messages with no wait
 * and no signal. Memory first, then disk (lib/boot-cache.ts, which files
 * everything under the account and drops it on sign-out).
 *
 * Never a source of truth: the server's answer is laid over it when it comes.
 */
import { dropSnapshot, readSnapshot, snapshotUser, writeSnapshot } from './boot-cache';
import type { ChatMessage } from './chat-messages';

/** Messages kept per conversation. */
const KEEP_MESSAGES = 60;
/** Conversations kept on disk: Android gives the whole app about 6 MB. */
const KEEP_CHATS = 40;
const INDEX = 'chats';

export interface SavedChat {
  live: ChatMessage[];
  legacy: ChatMessage[];
  /** The other person, the deal and accepted requests, as the server sent them. */
  deal: unknown;
  otherRead: string | null;
  draft: string;
}

const memory = new Map<string, SavedChat>();
const slot = (userId: string, id: string) => `${userId}:${id}`;

/** What is in memory now, for the first paint. */
export function peekChat(id: string): SavedChat | null {
  const user = snapshotUser();
  return (user && memory.get(slot(user, id))) || null;
}

export async function readChat(id: string): Promise<SavedChat | null> {
  const user = snapshotUser();
  if (!user) return null;
  const held = memory.get(slot(user, id));
  if (held) return held;
  const saved = await readSnapshot<SavedChat>(user, `chat.${id}`);
  if (!saved || !Array.isArray(saved.live) || !Array.isArray(saved.legacy)) return null;
  // Something newer may have been put there while the disk was read.
  if (!memory.has(slot(user, id))) memory.set(slot(user, id), saved);
  return memory.get(slot(user, id)) ?? saved;
}

/** Read the chats at the top of the inbox, so tapping one paints at once. */
export function warmChats(ids: string[]) {
  for (const id of ids.slice(0, 12)) void readChat(id);
}

let index: Promise<string[]> | null = null;
let indexUser: string | null = null;

/** Newest first; the ones that fall off the end leave the disk. */
function remember(user: string, id: string) {
  if (indexUser !== user) {
    indexUser = user;
    index = readSnapshot<string[]>(user, INDEX).then((l) => (Array.isArray(l) ? l : []));
  }
  index = index!.then((list) => {
    if (list[0] === id) return list;
    const next = [id, ...list.filter((x) => x !== id)];
    for (const old of next.slice(KEEP_CHATS)) dropSnapshot(user, `chat.${old}`);
    const kept = next.slice(0, KEEP_CHATS);
    writeSnapshot(user, INDEX, kept);
    return kept;
  });
}

export function saveChat(id: string, chat: SavedChat) {
  const user = snapshotUser();
  if (!user) return;
  memory.set(slot(user, id), chat);
  writeSnapshot(user, `chat.${id}`, {
    ...chat,
    legacy: chat.legacy.slice(-KEEP_MESSAGES),
    // A pasted picture is megabytes of text: it stays in memory only.
    live: chat.live.slice(-KEEP_MESSAGES).filter((m) => !m.files?.some((f) => f.uri.startsWith('data:'))),
  } satisfies SavedChat);
  remember(user, id);
}

/** Sign-out and account switch. The disk copy is boot-cache's to clear. */
export function forgetChats() {
  memory.clear();
  indexUser = null;
}

