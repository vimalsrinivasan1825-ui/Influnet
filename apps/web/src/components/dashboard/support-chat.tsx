"use client";

/**
 * Influnet Support: one chat with the team, pink wherever it appears so it is
 * never taken for a chat with a brand or a creator. Used as a pane in Messages
 * and on its own at /dashboard/support. The team answers from the console.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import { ArrowUp, Loader2 } from "lucide-react";
import { SUPPORT_LINE, SUPPORT_NAME, SUPPORT_TOPICS, supportWelcome, type SupportChatMessage } from "@influnet/core";
import { apiFetch } from "@/lib/api-client";
import { track } from "@/lib/analytics";
import { cn } from "@/lib/utils";
import { useAuthStore } from "@/store/auth-store";

const LOOK_AGAIN_MS = 8000;
const LIST_MS = 30000;

const dayOf = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });
const timeOf = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });

/** Runs `look` now, on a timer, and when the tab comes back; never in a hidden tab. */
function useLook(look: () => void, ms: number) {
  useEffect(() => {
    const go = () => document.visibilityState === "visible" && look();
    go();
    const timer = setInterval(go, ms);
    document.addEventListener("visibilitychange", go);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", go);
    };
  }, [look, ms]);
}

/** The pink row above the chats. */
export function SupportRow({ active, onOpen }: { active: boolean; onOpen: () => void }) {
  const [sum, setSum] = useState<{ last: SupportChatMessage | null; unread: number } | null>(null);
  const look = useCallback(() => {
    void apiFetch("/api/support/chat?summary=1").then((res) => res.ok && res.data && setSum(res.data));
  }, []);
  useLook(look, LIST_MS);
  const unread = active ? 0 : (sum?.unread ?? 0);

  return (
    <button
      type="button"
      onClick={() => {
        setSum((s) => s && { ...s, unread: 0 });
        onOpen();
      }}
      className={cn(
        "theme-brand mb-2 flex w-full items-center gap-2.5 rounded-xl border bg-brand-soft px-3 py-2.5 text-left transition-colors hover:border-brand",
        active ? "border-brand" : "border-brand/25",
      )}
    >
      <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-white">
        <Image src="/influet_logo.png" alt="" width={24} height={24} className="size-6 object-contain" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[0.8125rem] font-bold text-brand-strong">{SUPPORT_NAME}</span>
        <span className={cn("block truncate text-[0.6875rem]", unread ? "font-bold text-content" : "font-medium text-content-soft")}>
          {sum?.last ? `${sum.last.from_admin ? "" : "You: "}${sum.last.body}` : "Chat with our team"}
        </span>
      </span>
      {unread > 0 && (
        <span aria-label={`${unread} unread`} className="flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full bg-brand px-1 text-[0.625rem] font-bold text-white">
          {unread > 99 ? "99+" : unread}
        </span>
      )}
    </button>
  );
}

function Bubble({ team, body, when }: { team: boolean; body: string; when?: string }) {
  return (
    <div className={cn("flex max-w-[82%] flex-col gap-1", team ? "items-start self-start" : "items-end self-end")}>
      <p
        className={cn(
          "whitespace-pre-wrap break-words rounded-2xl px-4 py-2.5 text-sm leading-relaxed [overflow-wrap:anywhere]",
          team ? "rounded-bl-md bg-brand-soft text-content" : "rounded-br-md bg-brand text-white",
        )}
      >
        {body}
      </p>
      {when && <span className="text-[0.6875rem] text-content-muted">{when}</span>}
    </div>
  );
}

export function SupportChat({ className }: { className?: string }) {
  const name = useAuthStore((s) => s.user?.name);
  const [messages, setMessages] = useState<SupportChatMessage[] | null>(null);
  const [solved, setSolved] = useState(false);
  const [error, setError] = useState("");
  const [text, setText] = useState("");
  const [topic, setTopic] = useState<string | null>(null);
  const [sending, setSending] = useState<string | null>(null);
  const [failed, setFailed] = useState("");
  const end = useRef<HTMLDivElement>(null);
  /** Goes up with every message sent, so an older answer never hides it. */
  const run = useRef(0);

  const look = useCallback(() => {
    const mine = run.current;
    void apiFetch("/api/support/chat?read=1").then((res) => {
      if (mine !== run.current) return;
      if (!res.ok || !res.data) return setError(res.error || "Could not load the chat.");
      setError("");
      setMessages(res.data.messages);
      setSolved(res.data.solved);
    });
  }, []);
  useLook(look, LOOK_AGAIN_MS);

  const count = messages?.length ?? 0;
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [count, sending]);

  async function send() {
    const message = text.trim();
    if (!message || sending) return;
    run.current += 1;
    setText("");
    setFailed("");
    setSending(message);
    const res = await apiFetch<{ message: SupportChatMessage }>("/api/support/chat", {
      method: "POST",
      body: JSON.stringify({
        message,
        category: topic ?? undefined,
        // The page only, never the full address: a query can carry a token.
        context: { route: window.location.pathname, platform: "web", user_agent: navigator.userAgent.slice(0, 200) },
      }),
    });
    run.current += 1;
    setSending(null);
    if (!res.ok || !res.data) {
      setText((now) => (now ? `${message}\n${now}` : message));
      setFailed(res.error || "Your message was not sent. Please try again.");
      return;
    }
    if (!count) track("support_ticket_opened", { category: topic ?? "other" });
    const sent = res.data.message;
    setSolved(false);
    setMessages((now) => [...(now ?? []).filter((m) => m.id !== sent.id), sent]);
  }

  return (
    <section aria-label={SUPPORT_NAME} className={cn("theme-brand flex min-h-0 flex-1 flex-col bg-surface-card", className)}>
      <header className="flex items-center gap-3 border-b border-brand/15 bg-brand-soft px-4 py-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-white">
          <Image src="/influet_logo.png" alt="" width={28} height={28} className="size-7 object-contain" />
        </span>
        <div className="min-w-0">
          <h1 className="truncate text-sm font-bold text-brand-strong">{SUPPORT_NAME}</h1>
          <p className="truncate text-xs text-content-soft">{SUPPORT_LINE}</p>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4 sm:p-5">
        {!messages ? (
          error ? (
            <div className="m-auto flex flex-col items-center gap-3 text-sm text-content-soft">
              {error}
              <button type="button" onClick={look} className="rounded-xl bg-brand px-4 py-2 text-sm font-semibold text-white">Try again</button>
            </div>
          ) : (
            <Loader2 className="m-auto size-6 animate-spin text-brand" aria-label="Loading" />
          )
        ) : (
          <>
            <Bubble team body={supportWelcome(name)} />
            {!count && !sending && (
              <div className="flex flex-wrap gap-2">
                {SUPPORT_TOPICS.map((s) => (
                  <button
                    key={s.key}
                    type="button"
                    aria-pressed={topic === s.key}
                    onClick={() => setTopic(topic === s.key ? null : s.key)}
                    className={cn(
                      "rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors",
                      topic === s.key ? "border-brand bg-brand text-white" : "border-brand/30 text-brand-strong hover:bg-brand-soft",
                    )}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            )}
            {messages.map((m, i) => (
              <div key={m.id} className="contents">
                {(i === 0 || dayOf(messages[i - 1]!.created_at) !== dayOf(m.created_at)) && (
                  <span className="self-center text-[0.6875rem] font-semibold text-content-muted">{dayOf(m.created_at)}</span>
                )}
                <Bubble team={m.from_admin} body={m.body} when={timeOf(m.created_at)} />
              </div>
            ))}
            {sending && <Bubble team={false} body={sending} when="Sending…" />}
            {solved && !sending && <p className="self-center text-xs text-content-muted">Marked as solved. Still need help? Just write again.</p>}
            <div ref={end} />
          </>
        )}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
        className="border-t border-hairline p-3 sm:p-4"
      >
        {failed && <p role="alert" className="pb-2 text-xs font-semibold text-danger">{failed}</p>}
        <div className="flex items-end gap-2">
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
              e.preventDefault();
              void send();
            }}
            rows={1}
            maxLength={5000}
            placeholder="Write to our team"
            aria-label={`Message to ${SUPPORT_NAME}`}
            className="max-h-40 min-h-11 flex-1 resize-none rounded-2xl border border-hairline bg-surface-card px-4 py-2.5 text-sm text-content outline-none [field-sizing:content] focus:border-brand"
          />
          <button
            type="submit"
            disabled={!text.trim() || !!sending}
            aria-label="Send message"
            className="flex size-11 shrink-0 items-center justify-center rounded-full bg-brand text-white transition-opacity disabled:opacity-40"
          >
            <ArrowUp className="size-5" />
          </button>
        </div>
      </form>
    </section>
  );
}
