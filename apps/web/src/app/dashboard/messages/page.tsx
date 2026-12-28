"use client";

import { Suspense, useCallback, useEffect, useMemo, useState, useRef } from "react";
import dynamic from "next/dynamic";
import { useRouter, useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { apiFetch } from "@/lib/api-client";
import type { Channel as StreamChannel, StreamChat } from "stream-chat";
import { dropSavedChat, readSavedChats, saveChat } from "@/lib/chat-store";
import {
  KEPT_MESSAGES,
  channelName,
  heldChannel,
  loadRecentChannels,
  openChat,
  restoreChannels,
  savedForm,
  settleChannel,
  useChatConnection,
} from "@/lib/stream-client";
import { MessageSquare, Plus, FolderKanban, MoreVertical, Pin, PinOff, Trash2, Loader2, ArrowLeft, Flag } from "lucide-react";
import { toast } from "sonner";
import { Avatar } from "@/components/ui/avatar";
import { DealPanel } from "@/components/dashboard/deal-panel";
import { SupportChat, SupportRow } from "@/components/dashboard/support-chat";
import { ReportDialog } from "@/components/safety/report-dialog";
import { cn } from "@/lib/utils";

// The kit is large; the list on the left does not need it.
const loadThread = () => import("@/components/dashboard/chat-thread").then((m) => m.ChatThread);
const ChatThread = dynamic(loadThread, { ssr: false, loading: () => <ThreadSkeleton /> });

interface Participant {
  user_id: string;
  profile?: { user_id?: string; name?: string; avatar_url?: string | null };
}
interface Conversation {
  id: string;
  participants?: Participant[];
  messages?: { body?: string; content?: string; created_at?: string; sender_user_id?: string }[];
  /** The caller's own pin state — /api/conversations sets this per row. */
  pinned?: boolean;
  updated_at?: string;
}
interface ProjectConversation {
  project_id: string;
  conversation_id?: string | null;
  title: string;
  partner?: { id?: string; name?: string; company_name?: string; username?: string; avatar_url?: string | null };
}

/** Bubbles where the messages will be, for a chat this browser has never opened. */
function ThreadSkeleton() {
  return (
    <div role="status" aria-label="Loading messages" className="flex flex-1 flex-col justify-end gap-3 p-6">
      {["w-52", "ml-auto w-64", "w-72", "ml-auto w-40", "w-44"].map((w, i) => (
        <div key={i} className={cn("h-10 animate-pulse rounded-2xl bg-surface-muted", w)} />
      ))}
    </div>
  );
}

interface SavedList {
  conversations: Conversation[];
  projects: ProjectConversation[];
  hasMore: boolean;
}

/** "14:05" today, "Mon" this week, "3 Dec" before that. */
function shortWhen(at: string | Date | null | undefined): string {
  if (!at) return "";
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return "";
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
  if (now.getTime() - d.getTime() < 6 * 86_400_000) return d.toLocaleDateString("en-IN", { weekday: "short" });
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

/** What the list shows about a chat that the server's list cannot know: it changes while you look. */
interface LiveRow {
  unread: number;
  text: string | null;
  mine: boolean;
  at: string | Date | null;
  typing: boolean;
}

function liveRow(client: StreamChat, conversationId: string): LiveRow | null {
  const channel = heldChannel(client, conversationId);
  if (!channel) return null;
  const last = [...channel.state.latestMessages].reverse().find((m) => m.type !== "deleted" && !m.deleted_at);
  const photo = last?.attachments?.some((a) => a.type === "image" && !a.og_scrape_url);
  return {
    unread: channel.countUnread(),
    text: last ? last.text || (photo ? "Photo" : last.attachments?.length ? "Attachment" : "") : null,
    mine: last?.user?.id === client.userID,
    at: last?.created_at ?? null,
    typing: Object.keys(channel.state.typing).some((id) => id !== client.userID),
  };
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <div className="px-2 pb-1 pt-2 text-[0.5625rem] font-bold uppercase tracking-[0.08em] text-content-muted">
      {children}
    </div>
  );
}

/** Chats per page. */
const PAGE = 30;

// ── Main Messages Content ───────────────────────────────────────────
function MessagesContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [projects, setProjects] = useState<ProjectConversation[]>([]);
  // What the next fetch asks for: how many, and the chat the link names, which
  // may be older than the page.
  const wanted = useRef({ limit: PAGE, include: searchParams.get("conv") });
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [menuOpenConv, setMenuOpenConv] = useState<string | null>(null);
  // Report / block the other person in a chat — a conversation is where abuse
  // arrives (App Store 1.2 / Google UGC policy apply to the web twin too).
  const [reportTarget, setReportTarget] = useState<{ id: string; name: string } | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [activeChannel, setActiveChannel] = useState<StreamChannel | null>(null);
  /** The chat on screen now, for answers that arrive after another was opened. */
  const openId = useRef<string | null>(null);
  const [openFailed, setOpenFailed] = useState(false);
  /** The chat with our own team. Not one of the conversations: it has its own pane. */
  const [support, setSupport] = useState(false);
  // Who this conversation is with, resolved from our own tables. The Stream
  // channel name is shared by both members, so it can never be the partner's
  // name — that is what made each side see themselves in the header.
  const [activePartner, setActivePartner] = useState<string | null>(null);
  const [onlineUsers, setOnlineUsers] = useState<Record<string, boolean>>({});

  const [streamClient, setStreamClient] = useState<StreamChat | null>(null);
  const streamStatus = useChatConnection((s) => s.status);
  /** Goes up whenever a chat's own state moved, so the list is drawn again. */
  const [moved, setMoved] = useState(0);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpenConv(null);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  /** Chats the server has answered for in this visit; null until the first answer. */
  const live = useRef<Set<string> | null>(null);

  /** Bring a chat shown from its saved copy up to date, without taking it off the screen. */
  const catchUp = async (channel: StreamChannel) => {
    try {
      if (!live.current?.has(channel.cid)) await channel.watch({ presence: true });
      live.current?.add(channel.cid);
      await settleChannel(channel);
      if (document.visibilityState === "visible" && channel.countUnread() > 0) await channel.markRead();
    } catch {
      // The saved messages stay on screen.
    }
  };

  useEffect(() => {
    let gone = false;
    void loadThread();
    (async () => {
      // Read from this browser, so the page can open without the network.
      const { data: { session } } = await createClient().auth.getSession();
      const me = session?.user.id;
      if (gone) return;
      if (!me) {
        await fetchConversations();
        setLoading(false);
        return;
      }
      setUserId(me);
      const fresh = fetchConversations(me);
      const [saved, chat] = await Promise.all([readSavedChats(me), openChat(me)]);
      if (gone) return;
      const list = saved.get("list") as SavedList | undefined;
      saved.delete("list");
      if (chat) {
        restoreChannels(chat.client, saved.values());
        setStreamClient(chat.client);
        void chat.ready.then(async () => {
          if (gone) return;
          const recent = await loadRecentChannels(chat.client).catch(() => []);
          if (gone) return;
          live.current = new Set(recent.map((c) => c.cid));
          setMoved((n) => n + 1);
          // The chat on screen may have been showing its saved copy.
          const shown = openId.current && heldChannel(chat.client, openId.current);
          if (shown) await catchUp(shown);
        });
      }
      if (list && !answered.current) {
        setConversations(list.conversations);
        setProjects(list.projects);
        setHasMore(list.hasMore);
        setLoading(false);
      }
      await fresh;
      if (!gone) setLoading(false);
    })();
    return () => {
      gone = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Redraw the list as chats move, and keep the device's copy up to date.
  useEffect(() => {
    if (!streamClient || !userId) return;
    let redraw: ReturnType<typeof setTimeout> | undefined;
    const changed = new Set<string>();
    let saving: ReturnType<typeof setTimeout> | undefined;
    const save = () => {
      saving = undefined;
      if (streamClient.userID !== userId) return;
      for (const cid of changed) {
        const channel = streamClient.activeChannels[cid];
        if (channel?.initialized && channel.id) void saveChat(userId, channel.id, savedForm(channel));
      }
      changed.clear();
    };
    const { unsubscribe } = streamClient.on((e) => {
      if (e.type === "health.check") return;
      redraw ??= setTimeout(() => {
        redraw = undefined;
        setMoved((n) => n + 1);
      }, 60);
      if (e.type === "typing.start" || e.type === "typing.stop" || e.type.startsWith("user.")) return;
      if (e.cid) changed.add(e.cid);
      // Everything was just read again from the server.
      else if (e.type === "connection.recovered" || e.type === "channels.queried") Object.keys(streamClient.activeChannels).forEach((cid) => changed.add(cid));
      if (changed.size) saving ??= setTimeout(save, 1200);
    });
    const now = () => saving && (clearTimeout(saving), save());
    window.addEventListener("pagehide", now);
    return () => {
      unsubscribe();
      clearTimeout(redraw);
      now();
      window.removeEventListener("pagehide", now);
    };
  }, [streamClient, userId]);

  // Deep-link from a notification (?conv=…). This has to wait for BOTH the
  // conversation list and the Stream client: openConversation() resolves the
  // other participant from `conversations`, so firing it on mount — while the
  // list was still empty — selected nothing and left the pane stuck on
  // "Loading conversation…" with no clue which chat was meant.
  // ?new=<user id>, from a profile: open the chat with them, starting one if
  // there is none. The server decides whether these two may talk.
  const newWith = searchParams.get("new");
  useEffect(() => {
    if (!newWith) return;
    void apiFetch<{ conversation: { id: string } }>("/api/conversations", { method: "POST", body: JSON.stringify({ other_user_id: newWith }) }).then((res) => {
      if (res.ok && res.data) router.replace(`/dashboard/messages?conv=${res.data.conversation.id}`);
      else toast.error(res.error || "Could not open the chat.");
    });
  }, [newWith, router]);

  const deepLinked = useRef<string | null>(null);
  useEffect(() => {
    const convFromUrl = searchParams.get("conv");
    if (!convFromUrl || loading || !streamClient) return;
    if (deepLinked.current === convFromUrl) return;

    const conv = conversations.find((c) => c.id === convFromUrl);
    const project = projects.find((p) => p.conversation_id === convFromUrl);
    const otherId =
      conv?.participants?.find((p) => p.user_id !== userId)?.user_id ?? project?.partner?.id;
    if (!conv && !project) {
      // Older than the loaded page: ask for it by name, once. Still missing
      // after that means it is not ours.
      if (wanted.current.include !== convFromUrl) {
        wanted.current.include = convFromUrl;
        void fetchConversations();
      }
      return;
    }

    deepLinked.current = convFromUrl;
    openConversation(convFromUrl, otherId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, loading, streamClient, conversations, projects, userId]);

  useEffect(() => {
    if (!streamClient || (conversations.length === 0 && projects.length === 0)) return;

    const userIds = new Set<string>();
    conversations.forEach((c) => {
      const other = c.participants?.find((p) => p.user_id !== userId);
      if (other?.user_id) userIds.add(other.user_id);
    });
    projects.forEach((p) => {
      if (p.partner?.id) userIds.add(p.partner.id);
    });

    const usersToQuery = Array.from(userIds);
    if (usersToQuery.length === 0) return;

    const initPresence = async () => {
      try {
        const res = await streamClient.queryUsers({ id: { $in: usersToQuery } }, { id: 1 }, { presence: true });
        const initOnline: Record<string, boolean> = {};
        res.users.forEach((u) => {
          initOnline[u.id] = !!u.online;
        });
        setOnlineUsers((prev) => ({ ...prev, ...initOnline }));
      } catch (e) {
        console.error("Failed to query user presence:", e);
      }
    };
    initPresence();

    const handlePresence = (e: any) => {
      if (e.user && e.user.id) {
        setOnlineUsers((prev) => ({ ...prev, [e.user.id]: !!e.user.online }));
      }
    };

    streamClient.on("user.presence.changed", handlePresence);
    return () => {
      streamClient.off("user.presence.changed", handlePresence);
    };
  }, [streamClient, conversations, projects, userId]);

  /** True once the server has answered: the saved list must not replace that. */
  const answered = useRef(false);
  const fetchConversations = async (me = userId) => {
    try {
      const { limit, include } = wanted.current;
      const res = await apiFetch<{ conversations: Conversation[]; projects: ProjectConversation[]; has_more?: boolean }>(
        `/api/conversations?limit=${limit}${include ? `&include=${encodeURIComponent(include)}` : ""}`,
      );
      if (res.ok && res.data) {
        // Pinned first, then whatever order the route returned (newest activity).
        const convs = [...(res.data.conversations || [])].sort(
          (a, b) => Number(!!b.pinned) - Number(!!a.pinned),
        );
        setConversations(convs);
        setProjects(res.data.projects || []);
        setHasMore(!!res.data.has_more);
        answered.current = true;
        if (me) void saveChat(me, "list", { conversations: convs, projects: res.data.projects || [], hasMore: !!res.data.has_more } satisfies SavedList);
      }
    } catch (e) {
      console.error(e);
    }
  };

  const showOlder = async () => {
    wanted.current.limit += PAGE;
    setLoadingMore(true);
    await fetchConversations();
    setLoadingMore(false);
  };

  /** For a chat this browser does not hold. Nearly always it exists; if not, the server makes it. */
  const fetchChannel = async (client: StreamChat, convId: string, otherUserId: string) => {
    const [found] = await client.queryChannels(
      { type: "messaging", cid: { $eq: `messaging:${channelName(convId)}` }, members: { $in: [client.userID!] } },
      [],
      { watch: true, state: true, presence: true, limit: 1, message_limit: KEPT_MESSAGES },
    );
    if (found) return found;
    const made = await apiFetch("/api/stream/channel", {
      method: "POST",
      body: JSON.stringify({ conversationId: convId, otherUserId }),
    });
    if (!made.ok) throw new Error(made.error || "Could not open the chat");
    const channel = client.channel("messaging", channelName(convId));
    await channel.watch({ presence: true });
    return channel;
  };

  const openConversation = async (convId: string, otherUserId?: string) => {
    const conv = conversations.find((c) => c.id === convId);
    const other = conv?.participants?.find((p) => p.user_id !== userId);
    const projectPartner = projects.find((p) => p.conversation_id === convId)?.partner;
    const otherId = otherUserId ?? other?.user_id ?? projectPartner?.id;
    // All in one go, so another person's messages are never under this name.
    const held = streamClient && heldChannel(streamClient, convId);
    openId.current = convId;
    setSupport(false);
    setOpenFailed(false);
    setActiveConvId(convId);
    setActivePartner(other?.profile?.name || projectPartner?.company_name || projectPartner?.name || null);
    setActiveChannel(held || null);
    if (held) {
      if (live.current && !live.current.has(held.cid)) void catchUp(held);
      return;
    }
    if (!streamClient || !otherId) {
      setOpenFailed(true);
      return;
    }
    try {
      const channel = await fetchChannel(streamClient, convId, otherId);
      live.current?.add(channel.cid);
      if (openId.current === convId) setActiveChannel(channel);
    } catch (err) {
      console.error("[Stream] Failed to open channel:", err);
      if (openId.current === convId) setOpenFailed(true);
    }
  };

  const startProjectConversation = async (project: ProjectConversation) => {
    if (project.conversation_id) {
      openConversation(project.conversation_id, project.partner?.id);
      return;
    }
    const partnerId = project.partner?.id;
    if (!partnerId) return;
    try {
      const res = await apiFetch<{ conversation: { id: string } }>("/api/conversations", {
        method: "POST",
        body: JSON.stringify({ other_user_id: partnerId }),
      });
      if (res.ok && res.data?.conversation) {
        await fetchConversations();
        openConversation(res.data.conversation.id, partnerId);
        setActivePartner(project.partner?.company_name || project.partner?.name || null);
      }
    } catch (e) {
      console.error(e);
    }
  };

  const togglePin = async (convId: string, next: boolean) => {
    setMenuOpenConv(null);
    const res = await apiFetch(`/api/conversations/${convId}/pin`, {
      method: "PATCH",
      body: JSON.stringify({ pinned: next }),
    });
    if (!res.ok) {
      toast.error(res.error || "Could not update the pin.");
      return;
    }
    await fetchConversations();
  };

  const deleteConversation = async (convId: string) => {
    setMenuOpenConv(null);
    try {
      const res = await apiFetch(`/api/conversations/${convId}`, { method: "DELETE" });
      if (res.ok) {
        if (userId) void dropSavedChat(userId, channelName(convId));
        if (activeConvId === convId) {
          openId.current = null;
          setActiveConvId(null);
          setActiveChannel(null);
          setActivePartner(null);
        }
        await fetchConversations();
      }
    } catch (e) {
      console.error(e);
    }
  };

  /** Pinned first, then by the newest message, counting ones that just arrived. */
  const rows = useMemo(() => {
    const at = (r: { c: Conversation; live: LiveRow | null }) =>
      Math.max(r.live?.at ? new Date(r.live.at).getTime() : 0, r.c.updated_at ? new Date(r.c.updated_at).getTime() : 0);
    return conversations
      .map((c) => ({ c, live: streamClient ? liveRow(streamClient, c.id) : null }))
      .sort((a, b) => Number(!!b.c.pinned) - Number(!!a.c.pinned) || at(b) - at(a));
    // `moved` stands for the chats' own state, which React cannot see.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversations, streamClient, moved]);

  const closeConversation = useCallback(() => {
    openId.current = null;
    setActiveConvId(null);
    setSupport(false);
  }, []);

  if (loading) {
    return (
      <div className="flex h-[calc(100vh-4rem)] items-center justify-center bg-surface">
        <Loader2 className="size-7 animate-spin text-brand" />
      </div>
    );
  }

  return (
    <div className="flex h-[calc(100vh-4rem)] overflow-hidden bg-surface">
      {/* Sidebar — full-width on mobile; hides when a conversation is open so
          the chat gets the whole screen (single-pane). Two-pane on md+. */}
      <div
        className={cn(
          "flex w-full max-w-[20rem] shrink-0 flex-col border-r border-hairline bg-surface-card max-md:max-w-none",
          (activeConvId || support) && "max-md:hidden",
        )}
      >
        <div className="flex items-center justify-between px-4 pb-2 pt-4">
          <h2 className="text-base font-semibold tracking-tight text-content">Messages</h2>
          {streamStatus === "offline" && <span className="text-xs font-semibold text-content-muted">Offline</span>}
        </div>

        <div ref={menuRef} className="flex flex-1 flex-col gap-0.5 overflow-y-auto px-3 py-2">
          <SupportRow
            active={support}
            onOpen={() => {
              closeConversation();
              setSupport(true);
            }}
          />

          {/* Active projects */}
          {projects.length > 0 && (
            <>
              <SectionLabel>Active projects</SectionLabel>
              {projects.map((p) => (
                <button
                  key={`project-${p.project_id}`}
                  onClick={() => startProjectConversation(p)}
                  className={cn(
                    "flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left transition-colors",
                    activeConvId === p.conversation_id ? "bg-brand-soft" : "hover:bg-surface-muted",
                  )}
                >
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-ok-soft text-ok">
                    <FolderKanban className="size-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5">
                      <span className="block truncate text-[0.8125rem] font-bold text-content">{p.title}</span>
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span className="block truncate text-[0.6875rem] font-medium text-content-soft">
                        {p.partner?.company_name || p.partner?.name || p.partner?.username || "Partner"}
                        {p.conversation_id ? " · Active" : " · Start chat"}
                      </span>
                      {p.partner?.id && onlineUsers[p.partner.id] && (
                        <span className="size-1.5 shrink-0 rounded-full bg-brand" title="Online" />
                      )}
                    </span>
                  </span>
                  {!p.conversation_id && <Plus className="size-3.5 shrink-0 text-brand" />}
                </button>
              ))}
              <div className="mx-2 my-1 h-px bg-hairline" />
            </>
          )}

          {/* Chats */}
          {conversations.length === 0 && projects.length === 0 ? (
            <div className="rounded-xl bg-surface-muted px-5 py-8 text-center text-sm font-semibold text-content-muted">
              <MessageSquare className="mx-auto mb-2 size-6 opacity-40" />
              No conversations yet
            </div>
          ) : (
            <>
              {conversations.length > 0 && (
                <SectionLabel>{conversations.some((c) => c.pinned) ? "Pinned" : "Chats"}</SectionLabel>
              )}
              {rows.map(({ c, live }, i) => {
                const other = c.participants?.find((p) => p.user_id !== userId)?.profile;
                const otherId = c.participants?.find((p) => p.user_id !== userId)?.user_id;
                const isActive = activeConvId === c.id;
                const isMenuOpen = menuOpenConv === c.id;
                const lastMsg = c.messages?.[c.messages.length - 1];
                const unread = isActive ? 0 : (live?.unread ?? 0);
                const preview = live?.text ?? lastMsg?.body ?? lastMsg?.content;
                const mine = live?.text != null ? live.mine : lastMsg?.sender_user_id === userId;
                const firstUnpinned =
                  !c.pinned && i > 0 && !!rows[i - 1]?.c.pinned;
                return (
                  <div key={c.id} className="contents">
                  {firstUnpinned && <SectionLabel>Chats</SectionLabel>}
                  <div
                    className={cn(
                      "group relative flex items-center rounded-xl",
                      isActive && "bg-brand-soft",
                    )}
                  >
                    <button
                      data-chat={c.id}
                      onClick={() => openConversation(c.id, otherId)}
                      className="flex min-w-0 flex-1 items-center gap-2.5 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-surface-muted"
                    >
                      <div className="relative">
                        <Avatar name={other?.name} src={other?.avatar_url} size="sm" />
                        {other?.user_id && onlineUsers[other.user_id] && (
                          <div className="absolute -bottom-0.5 -right-0.5 size-3 rounded-full border-2 border-surface-card bg-brand" title="Online" />
                        )}
                      </div>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1 truncate text-[0.8125rem] font-bold text-content">
                          {c.pinned && <Pin className="size-3 shrink-0 text-content-muted" />}
                          <span className="min-w-0 flex-1 truncate">{other?.name || (otherId ? "Unknown" : "Deleted account")}</span>
                          <span className={cn("shrink-0 text-[0.625rem] font-semibold", unread ? "text-brand" : "text-content-muted")}>
                            {shortWhen(live?.at ?? c.updated_at)}
                          </span>
                        </span>
                        <span className="flex items-center gap-1.5">
                          <span
                            className={cn(
                              "min-w-0 flex-1 truncate text-[0.6875rem]",
                              live?.typing ? "font-semibold text-brand" : unread ? "font-bold text-content" : "font-medium text-content-soft",
                            )}
                          >
                            {live?.typing ? "typing…" : preview == null ? "No messages yet" : `${mine ? "You: " : ""}${preview}`}
                          </span>
                          {unread > 0 && (
                            <span
                              aria-label={`${unread} unread`}
                              className="flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full bg-brand px-1 text-[0.625rem] font-bold text-white"
                            >
                              {unread > 99 ? "99+" : unread}
                            </span>
                          )}
                        </span>
                      </span>
                    </button>

                    <div className="relative shrink-0 pr-1">
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setMenuOpenConv(isMenuOpen ? null : c.id);
                        }}
                        className={cn(
                          "rounded-md p-1.5 text-content-muted transition-opacity hover:text-content",
                          isMenuOpen ? "opacity-100" : "opacity-0 group-hover:opacity-100",
                        )}
                      >
                        <MoreVertical className="size-3.5" />
                      </button>
                      {isMenuOpen && (
                        <div className="absolute bottom-full right-0 z-20 mb-1 min-w-[9rem] overflow-hidden rounded-xl border border-hairline bg-surface-card shadow-[var(--shadow-pop)]">
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              togglePin(c.id, !c.pinned);
                            }}
                            className="flex w-full items-center gap-2 px-3 py-2 text-xs font-semibold text-content transition-colors hover:bg-surface-muted"
                          >
                            {c.pinned ? (
                              <>
                                <PinOff className="size-3.5" /> Unpin
                              </>
                            ) : (
                              <>
                                <Pin className="size-3.5" /> Pin to top
                              </>
                            )}
                          </button>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              deleteConversation(c.id);
                            }}
                            className="flex w-full items-center gap-2 px-3 py-2 text-xs font-semibold text-danger transition-colors hover:bg-danger-soft"
                          >
                            <Trash2 className="size-3.5" /> Delete chat
                          </button>
                          {otherId && (
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                setMenuOpenConv(null);
                                setReportTarget({ id: otherId, name: other?.name || "this person" });
                              }}
                              className="flex w-full items-center gap-2 px-3 py-2 text-xs font-semibold text-danger transition-colors hover:bg-danger-soft"
                            >
                              <Flag className="size-3.5" /> Report or block
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                  </div>
                );
              })}
              {hasMore && (
                <button
                  onClick={showOlder}
                  disabled={loadingMore}
                  className="rounded-xl px-3 py-2.5 text-xs font-semibold text-content-soft transition-colors hover:bg-surface-muted disabled:opacity-60"
                >
                  {loadingMore ? "Loading…" : "Show older chats"}
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {/* Chat area — on mobile it's hidden until a conversation is open, then
          fills the screen. Always visible alongside the list on md+. */}
      <div
        className={cn(
          "str-chat flex min-w-0 flex-1 flex-col bg-surface-card",
          !activeConvId && !support && "max-md:hidden",
        )}
      >
        {(activeConvId || support) && (
          <button
            onClick={closeConversation}
            className="flex items-center gap-2 border-b border-hairline px-4 py-3 text-sm font-semibold text-content-soft transition-colors hover:text-content md:hidden"
          >
            <ArrowLeft className="size-4" /> Back to conversations
          </button>
        )}
        {/* The deal card rides above the chat: the request that started this
            conversation, and the accept → negotiate → propose → start-project
            steps, so nothing about the deal happens off-screen. */}
        {activeConvId && (
          <DealPanel
            key={activeConvId}
            conversationId={activeConvId}
            userId={userId}
            onProjectCreated={() => void fetchConversations()}
          />
        )}
        {support ? (
          <SupportChat />
        ) : !activeConvId ? (
          <div className="flex flex-1 flex-col items-center justify-center p-10 text-center">
            <span className="mb-4 flex size-16 items-center justify-center rounded-2xl bg-brand-soft text-brand">
              <MessageSquare className="size-7" />
            </span>
            <p className="text-sm font-bold text-content">Select a conversation</p>
            <p className="mt-1 text-xs text-content-muted">Choose a project or chat from the sidebar.</p>
          </div>
        ) : streamClient && activeChannel ? (
          <ChatThread
            client={streamClient}
            channel={activeChannel}
            title={activePartner ?? "Chat"}
            offline={streamStatus === "offline"}
          />
        ) : openFailed ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-10 text-center">
            <p className="text-sm font-semibold text-content-soft">This chat could not be opened.</p>
            <button
              onClick={() => void openConversation(activeConvId)}
              className="rounded-xl bg-brand px-4 py-2 text-sm font-semibold text-white"
            >
              Try again
            </button>
          </div>
        ) : (
          <ThreadSkeleton />
        )}
      </div>

      {reportTarget && (
        <ReportDialog
          open
          onClose={() => setReportTarget(null)}
          reportedId={reportTarget.id}
          reportedName={reportTarget.name}
          context={{ kind: "profile" }}
        />
      )}
    </div>
  );
}

export default function MessagesPage() {
  return (
    <Suspense
      fallback={
        <div className="flex h-[calc(100vh-4rem)] items-center justify-center bg-surface">
          <div className="size-8 animate-spin rounded-full border-[3px] border-hairline border-t-brand" />
        </div>
      }
    >
      <MessagesContent />
    </Suspense>
  );
}
