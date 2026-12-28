/**
 * One conversation, live.
 *
 * It opens on what the phone already holds (the inbox's live copy, then memory,
 * then disk) and lays the server's answer over that. Nothing waits for the
 * connection: a message written before it is up is in the thread at once and
 * goes out, in order, when it is.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import type { Channel } from 'stream-chat';
import type { Message } from '@influnet/types';
import { endpoints } from './api';
import { peekChat, readChat, saveChat } from './chat-cache';
import {
  fromPostgres,
  fromStream,
  mergeMessages,
  newMessageId,
  twinOf,
  withLatestPage,
  withMessage,
  type ChatMessage,
  type OutgoingFile,
  type StreamMessage,
} from './chat-messages';
import { markFetchStale } from './fetch-cache';
import { useNotificationSummary } from './notification-summary';
import { useLiveRefresh, useProposalLive } from './realtime';
import { getConversationChannel, getLastStreamFailureReason, heldConversationChannel, isStreamConfigured } from './stream';

const OLDER_PAGE = 30;
/** After a connection that failed, and between tries at one message. */
const RECONNECT_MS = [3_000, 8_000, 15_000, 30_000];
const RESEND_MS = [2_000, 5_000, 10_000];

/** Being sent right now, by any visit to any conversation. */
const inFlight = new Set<string>();

const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const pageOf = (channel: Channel) => channel.state.latestMessages.filter((m) => !m.status || m.status === 'received').map(fromStream);

/** Stream already has this id: an earlier try got through and only its answer was lost. */
const alreadySent = (err: unknown) => /already exists/i.test((err as Error)?.message ?? '');
/** The server said no, so asking again will not help. */
const refused = (err: unknown) => {
  const status = (err as { status?: number })?.status ?? (err as { response?: { status?: number } })?.response?.status;
  return typeof status === 'number' && status >= 400 && status < 500 && status !== 408 && status !== 429;
};

/**
 * Tell Stream — and our own notification rows — that this thread has been read.
 *
 * `channel.watch()` does NOT do this, so without it the Messages badge only ever
 * climbs. The notification rows go with it: they are about messages now read.
 */
async function markConversationRead(channel: Channel, id: string): Promise<void> {
  await channel.markRead().catch(() => {});
  await Promise.resolve(endpoints.markConversationNotificationsRead(id)).catch(() => {});
}

async function upload(channel: Channel, f: OutgoingFile) {
  if (f.image) {
    const { file } = await channel.sendImage(f.uri, f.name, f.mime);
    return { type: 'image', image_url: file, fallback: f.name };
  }
  const { file } = await channel.sendFile(f.uri, f.name, f.mime);
  return { type: 'file', asset_url: file, title: f.name, file_size: f.size, mime_type: f.mime };
}

export function useChat<Deal extends { other_user_id?: string | null }>(id: string, me: string | undefined) {
  const [start] = useState(() => ({ saved: peekChat(id), channel: heldConversationChannel(id) }));
  const [live, setLive] = useState<ChatMessage[]>(() =>
    start.channel ? withLatestPage(start.saved?.live ?? [], pageOf(start.channel)) : (start.saved?.live ?? []),
  );
  /** Pre-Stream history, from Postgres. */
  const [legacy, setLegacy] = useState<ChatMessage[]>(start.saved?.legacy ?? []);
  const [deal, setDeal] = useState<Deal | null>((start.saved?.deal as Deal) ?? null);
  /** Stream has no "delivered", so a tick is sent and two are read. */
  const [otherRead, setOtherRead] = useState<string | null>(start.saved?.otherRead ?? null);
  const [savedDraft, setSavedDraft] = useState(start.saved?.draft ?? '');
  const [error, setError] = useState<string | null>(null);
  const [typing, setTyping] = useState(false);
  const [online, setOnline] = useState(false);
  /** Nothing saved, nothing from the server yet. */
  const [loading, setLoading] = useState(!start.saved && !start.channel);

  const channelRef = useRef<Channel | null>(null);
  const unsubscribe = useRef<(() => void) | null>(null);
  const connecting = useRef(false);
  const other = useRef<string | null>(deal?.other_user_id ?? null);
  const gone = useRef(false);
  const failures = useRef(0);
  const retry = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const liveNow = useRef(live);
  liveNow.current = live;

  // ── Keeping it on the phone ─────────────────────────────────────────
  const ready = useRef(!!start.saved);
  const draft = useRef(savedDraft);
  const latest = useRef({ live, legacy, deal, otherRead });
  latest.current = { live, legacy, deal, otherRead };
  const saving = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const save = useCallback(() => {
    clearTimeout(saving.current);
    saving.current = undefined;
    // Not before the saved copy was read: an empty screen must not replace it.
    if (ready.current) saveChat(id, { ...latest.current, draft: draft.current });
  }, [id]);
  const saveSoon = useCallback(() => {
    saving.current ??= setTimeout(save, 500);
  }, [save]);
  useEffect(saveSoon, [live, legacy, deal, otherRead, saveSoon]);

  useEffect(() => {
    if (ready.current) return;
    let left = false;
    void readChat(id).then((saved) => {
      ready.current = true;
      if (left || !saved) return;
      setLive((now) => (now.length ? withLatestPage(saved.live, now) : saved.live));
      setLegacy((now) => (now.length ? now : saved.legacy));
      setDeal((now) => now ?? (saved.deal as Deal));
      setOtherRead((now) => now ?? saved.otherRead);
      setSavedDraft(saved.draft);
      if (!draft.current) draft.current = saved.draft;
      if (saved.live.length || saved.legacy.length) setLoading(false);
      const person = (saved.deal as Deal | null)?.other_user_id;
      if (person) connect.current(person);
    });
    return () => {
      left = true;
    };
  }, [id]);

  // ── Sending ─────────────────────────────────────────────────────────
  const line = useRef<Promise<void>>(Promise.resolve());

  const deliver = useCallback(async (m: ChatMessage) => {
    if (inFlight.has(m.id)) return;
    inFlight.add(m.id);
    try {
      for (let i = 0; ; i++) {
        const channel = channelRef.current;
        // Not connected: it stays "sending" and goes when the channel is back.
        if (!channel) return;
        try {
          const attachments = m.files?.length ? await Promise.all(m.files.map((f) => upload(channel, f))) : undefined;
          const res = await channel.sendMessage({ id: m.id, text: m.body, quoted_message_id: m.quoted?.copied ? undefined : m.quoted?.id, copied_quote: m.quoted?.copied ? { body: m.quoted.body, sender_user_id: m.quoted.sender_user_id } : undefined, attachments } as Parameters<Channel['sendMessage']>[0]);
          setLive((now) => withMessage(now, fromStream(res.message)));
          return;
        } catch (err) {
          if (alreadySent(err)) {
            const sent = channel.state.latestMessages.find((x) => x.id === m.id);
            setLive((now) => withMessage(now, sent ? fromStream(sent) : { ...m, status: undefined, files: undefined }));
            return;
          }
          if (refused(err) || i >= RESEND_MS.length) {
            if (__DEV__) console.warn('[chat] send failed:', err);
            setLive((now) => withMessage(now, { ...m, status: 'failed' }));
            return;
          }
          await pause(RESEND_MS[i]);
        }
      }
    } finally {
      inFlight.delete(m.id);
    }
  }, []);

  /** One after the other, so they arrive in the order they were written. */
  const enqueue = useCallback((m: ChatMessage) => {
    line.current = line.current.then(() => deliver(m));
  }, [deliver]);

  /** `all` also takes the ones that gave up, for when the signal is back. */
  const flush = useCallback((all = false) => {
    for (const m of liveNow.current) {
      if (m.status === 'failed' && all) setLive((now) => withMessage(now, { ...m, status: 'sending' }));
      if (m.status === 'sending' || (m.status === 'failed' && all)) enqueue({ ...m, status: 'sending' });
    }
  }, [enqueue]);

  const send = useCallback((body: string, files: OutgoingFile[], replyTo: ChatMessage | null) => {
    if (!me || (!body && !files.length)) return;
    // The request card and history from before Stream have no message there to quote.
    const inStream = replyTo && liveNow.current.some((m) => m.id === replyTo.id);
    const m: ChatMessage = {
      id: newMessageId(me),
      body,
      sender_user_id: me,
      created_at: new Date().toISOString(),
      deleted: false,
      attachments: [],
      reactions: [],
      quoted: replyTo ? { id: replyTo.id, body: inStream ? replyTo.body : replyTo.body.slice(0, 200), sender_user_id: replyTo.sender_user_id, copied: !inStream } : null,
      status: 'sending',
      files: files.length ? files : undefined,
    };
    setLive((now) => [...now, m]);
    void channelRef.current?.stopTyping().catch(() => {});
    enqueue(m);
  }, [me, enqueue]);

  const resend = useCallback((m: ChatMessage) => {
    const again: ChatMessage = { ...m, status: 'sending' };
    setLive((now) => withMessage(now, again));
    enqueue(again);
  }, [enqueue]);

  const onDraft = useCallback((text: string) => {
    draft.current = text;
    saveSoon();
    if (text) void channelRef.current?.keystroke().catch(() => {});
  }, [saveSoon]);

  // ── The live channel ────────────────────────────────────────────────
  const attach = useCallback((channel: Channel) => {
    if (gone.current || channelRef.current) return;
    channelRef.current = channel;
    failures.current = 0;
    const client = channel.getClient();
    const person = other.current ?? Object.keys(channel.state.members).find((u) => u !== client.userID) ?? null;
    other.current = person;

    const readAt = () => {
      const at = person && channel.state.read[person]?.last_read;
      if (at) setOtherRead(new Date(at).toISOString());
    };
    const isOnline = () => setOnline(!!person && channel.state.members[person]?.user?.online === true);
    const takeLatest = () => {
      setLive((now) => withLatestPage(now, pageOf(channel)));
      readAt();
      isOnline();
    };
    takeLatest();
    setError(null);
    setLoading(false);
    // Reading the screen IS reading the messages.
    void markConversationRead(channel, id);

    const take = (event: { message?: StreamMessage }) => {
      if (event.message) setLive((now) => (now.some((m) => m.id === event.message!.id) ? withMessage(now, fromStream(event.message!)) : now));
    };
    const subs = [
      channel.on('message.new', (event) => {
        if (!event.message) return;
        // Messages shows each thread's last line. Yours arrive here too.
        markFetchStale('conversations');
        setLive((now) => withMessage(now, fromStream(event.message!)));
        if (event.message.user?.id !== client.userID) {
          setTyping(false);
          void markConversationRead(channel, id);
        }
      }),
      channel.on('message.updated', take),
      channel.on('message.deleted', take),
      channel.on('reaction.new', take),
      channel.on('reaction.updated', take),
      channel.on('reaction.deleted', take),
      channel.on('message.read', (event) => {
        if (event.user?.id === person) readAt();
      }),
      channel.on('typing.start', (event) => {
        if (event.user?.id === person) setTyping(true);
      }),
      channel.on('typing.stop', (event) => {
        if (event.user?.id === person) setTyping(false);
      }),
      client.on('user.presence.changed', (event) => {
        if (event.user?.id === person) setOnline(!!event.user?.online);
      }),
      // The signal came back: what was missed, then what is waiting to go.
      client.on('connection.recovered', () => {
        takeLatest();
        flush(true);
      }),
    ];
    unsubscribe.current = () => subs.forEach((s) => s.unsubscribe());
    flush();
  }, [id, flush]);

  const connect = useRef<(person: string) => void>(() => {});
  connect.current = (person: string) => {
    other.current = person;
    if (gone.current || channelRef.current || connecting.current) return;
    if (!isStreamConfigured()) {
      setError('Chat is not configured in this build.');
      return;
    }
    connecting.current = true;
    clearTimeout(retry.current);
    void getConversationChannel(id, person)
      .catch(() => null)
      .then((channel) => {
        connecting.current = false;
        if (gone.current) return;
        if (channel) {
          attach(channel);
          return;
        }
        setLoading(false);
        // 'token_failed' is the server's refusal, not this phone's signal.
        setError(
          getLastStreamFailureReason() === 'token_failed'
            ? 'Chat is unavailable right now. Trying again…'
            : 'No connection. Your messages will send when it is back.',
        );
        retry.current = setTimeout(() => connect.current(person), RECONNECT_MS[Math.min(failures.current++, RECONNECT_MS.length - 1)]);
      });
  };

  /** Legacy history and the deal: our own API, whether or not Stream answers. */
  const load = useCallback(async () => {
    const [msgRes, dealRes] = await Promise.all([
      endpoints.listMessages<{ messages: Message[] }>(id),
      endpoints.getDeal<Deal>(id),
    ]);
    if (gone.current) return;
    if (msgRes.ok) {
      setLegacy((msgRes.data?.messages ?? []).map(fromPostgres));
      if (msgRes.data?.messages?.length) setLoading(false);
    }
    if (dealRes.ok) {
      ready.current = true;
      setDeal(dealRes.data ?? null);
      // The only place the API says who to open the channel with.
      if (dealRes.data?.other_user_id) connect.current(dealRes.data.other_user_id);
      else if (!channelRef.current) {
        // Their account is gone. What was said can still be read.
        void getConversationChannel(id, null).catch(() => null).then((channel) => {
          if (channel) attach(channel);
          else if (!gone.current) setLoading(false);
        });
      }
    } else {
      setLoading(false);
    }
  }, [id, attach]);

  // The other side accepting, a request changing, and declining or withdrawing
  // (which touch only project_proposals, hence its own watch: migration 148).
  useLiveRefresh('requests', load);
  useLiveRefresh('projects', load);
  useProposalLive(id, load);

  useEffect(() => {
    gone.current = false;
    if (start.channel) attach(start.channel);
    else if (other.current) connect.current(other.current);
    return () => {
      gone.current = true;
      clearTimeout(retry.current);
      unsubscribe.current?.();
      unsubscribe.current = null;
      channelRef.current = null;
    };
  }, [start, attach]);
  // Last out, after everything above has settled.
  useEffect(() => () => save(), [save]);

  // Anything that landed while this screen was in the background, or while the
  // socket was down, is only picked up by reading again.
  useFocusEffect(
    useCallback(() => {
      void load();
      const channel = channelRef.current;
      if (channel) {
        void channel.watch({ presence: true }).then(
          () => {
            setLive((now) => withLatestPage(now, pageOf(channel)));
            void markConversationRead(channel, id);
          },
          () => {},
        );
      }
      // On the way out, refresh the badges rather than leave a stale number.
      return () => {
        void useNotificationSummary.getState().refresh();
      };
    }, [load, id]),
  );

  // ── Older messages ──────────────────────────────────────────────────
  const more = useRef({ busy: false, end: false });
  const loadOlder = useCallback(async () => {
    const channel = channelRef.current;
    const sent = liveNow.current.filter((m) => !m.status);
    if (!channel || !sent.length || more.current.busy || more.current.end) return;
    more.current.busy = true;
    try {
      const oldest = sent.reduce((a, b) => (Date.parse(b.created_at) < Date.parse(a.created_at) ? b : a));
      const { messages } = await channel.query({ messages: { limit: OLDER_PAGE, id_lt: oldest.id } });
      more.current.end = messages.length < OLDER_PAGE;
      const join = (now: ChatMessage[]) => {
        const have = new Set(now.map((m) => m.id));
        return [...messages.map(fromStream).filter((m) => !have.has(m.id)), ...now];
      };
      // At once, not at the next draw: locate() asks for page after page.
      liveNow.current = join(liveNow.current);
      setLive(join);
    } catch {
      // The next scroll to the top asks again.
    } finally {
      more.current.busy = false;
    }
  }, []);

  // ── Acting on one message ───────────────────────────────────────────
  /**
   * Until older pages are read, the thread shows our own table's copies of them,
   * and a copy cannot take a reaction. Reads back to `m` and returns the real one.
   */
  const locate = useCallback(async (m: ChatMessage): Promise<ChatMessage | null> => {
    const from = Date.parse(m.created_at) - 60_000;
    for (let page = 0; page < 12 && channelRef.current && !more.current.end; page++) {
      const sent = liveNow.current.filter((x) => !x.status);
      if (!sent.length || Math.min(...sent.map((x) => Date.parse(x.created_at))) < from) break;
      if (more.current.busy) await pause(250);
      else await loadOlder();
    }
    return twinOf(m, liveNow.current);
  }, [loadOlder]);

  /** Tapping an emoji you already left takes it back, as on the web. False when it did not go. */
  const react = useCallback(async (m: ChatMessage, type: string): Promise<boolean> => {
    const channel = channelRef.current;
    if (!channel) return false;
    try {
      // The reaction events bring the new state; history from Postgres has none.
      if (m.reactions.find((r) => r.type === type)?.mine) await channel.deleteReaction(m.id, type);
      else await channel.sendReaction(m.id, { type });
      return true;
    } catch (err) {
      if (__DEV__) console.warn('[chat] reaction failed:', err);
      return false;
    }
  }, []);

  const remove = useCallback(async (m: ChatMessage): Promise<boolean> => {
    const channel = channelRef.current;
    if (!channel) return false;
    try {
      await channel.getClient().deleteMessage(m.id);
      setLive((now) => withMessage(now, { ...m, deleted: true }));
      return true;
    } catch {
      return false;
    }
  }, []);

  const messages = useMemo(() => mergeMessages(legacy, live), [legacy, live]);
  /** Only what Stream holds can be answered, reacted to or deleted. */
  const isLive = useCallback((m: ChatMessage) => liveNow.current.some((x) => x.id === m.id), []);

  return { messages, deal, otherRead, error, loading, typing, online, savedDraft, load, send, resend, onDraft, loadOlder, locate, react, remove, isLive };
}
