"use client";

/**
 * Find one creator, open them, and look whether their Influnet link is still on their
 * Instagram (migration 263). The list is every creator with a verified Instagram, those
 * whose link is gone first; typing finds any creator, verified or not.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { ChevronRight, ExternalLink, Loader2, Search, X } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { publicProfileUrlDisplay } from "@/lib/site";
import { ago, dateOnly, ErrorBanner, nf } from "@/components/dashboard/admin/kit";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input, InputGroup } from "@/components/ui/input";
import { SectionCard } from "@/components/ui/section-card";
import { Skeleton } from "@/components/ui/skeleton";
import { SegmentedTabs } from "@/components/ui/tabs";

const PATH = "/api/admin/verifications/link-checks";

export interface LinkPerson {
  user_id: string;
  username: string;
  name: string | null;
  is_test: boolean;
  instagram_handle: string | null;
  verified_at: string | null;
  state: string;
  last_checked_at: string | null;
  last_result: string | null;
  last_ok_at: string | null;
  missing_since: string | null;
  reminded_at: string | null;
  pause_on: string | null;
  paused_at: string | null;
  paid_project: boolean;
}
interface People {
  total: number;
  gone: number;
  people: LinkPerson[];
}
interface Found {
  result: "present" | "missing" | "old_link" | "unknown";
  reason: string;
  links: string[];
}
type Tone = "success" | "warning" | "danger" | "neutral";

/** Where a creator stands, in a few words. */
export function linkStanding(p: LinkPerson): [label: string, tone: Tone] {
  if (!p.verified_at) return ["Instagram not verified", "neutral"];
  if (p.paused_at) return ["Verification on hold", "danger"];
  if (p.state === "missing_once") return ["Gone at the last check", "warning"];
  if (p.state === "missing") return ["Gone, seen twice", "danger"];
  if (p.state === "would_pause") return ["Gone for over a week", "danger"];
  if (p.state === "old_link") return ["Shows their old link", "warning"];
  if (p.state === "ok") return ["Link is there", "success"];
  return p.last_result === "unknown" ? ["Could not tell", "neutral"] : ["Not checked yet", "neutral"];
}

/** What a look just found, and what happens now. */
export function lookWords(found: Found, mode: string | undefined, asked: boolean): { title: string; body: string; tone: Tone } {
  if (found.result === "present") return { title: "The link is there", body: "Their Influnet link is on their Instagram.", tone: "success" };
  if (found.result === "old_link") return { title: "Their old link is there", body: "It points at a username they had before, so it no longer opens their page.", tone: "warning" };
  if (found.result === "unknown") {
    const why: Record<string, string> = {
      private: "Their Instagram is private.",
      wrong_account: "That Instagram name now belongs to another account.",
      no_username: "They have no Influnet username to look for.",
    };
    return { title: "Could not tell", body: `${why[found.reason] ?? "Instagram did not give the full list of links."} This never counts as removed.`, tone: "neutral" };
  }
  const typed = found.reason === "bio_text_only" ? "It is typed in their bio, but not as a link people can tap. " : "";
  const next = asked
    ? "They are being asked to put it back."
    : mode === "off" || mode === "report"
      ? "It is only written down here. They are not told."
      : "They are asked for it after a second check, a day later, says the same.";
  return { title: "The link is gone", body: typed + next, tone: "danger" };
}

const BOX: Record<Tone, string> = {
  success: "bg-ok-soft text-ok", warning: "bg-warn-soft text-warn", danger: "bg-danger-soft text-danger", neutral: "bg-surface-muted text-content",
};

export function LinkPeople({ mode, isSuper, onChanged }: { mode: string | undefined; isSuper: boolean; onChanged: () => void }) {
  const [text, setText] = useState("");
  const [show, setShow] = useState<"all" | "gone">("all");
  const [data, setData] = useState<People | null>(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState<LinkPerson | null>(null);
  const asked = useRef(0);
  const q = text.trim();

  const load = useCallback(async () => {
    const mine = ++asked.current;
    const res = await apiFetch<People>(`${PATH}?${new URLSearchParams({ ...(q && { q }), ...(show === "gone" && { gone: "1" }) })}`);
    // A slower answer to an earlier word must not replace this one.
    if (mine !== asked.current) return;
    if (!res.ok || !res.data) return setError(res.error ?? "Could not load the creators");
    setError("");
    setData(res.data);
  }, [q, show]);

  useEffect(() => {
    const wait = setTimeout(() => void load(), q ? 250 : 0);
    return () => clearTimeout(wait);
  }, [load, q]);

  const people = data?.people ?? [];
  // Still open after a check moves them out of the list being shown.
  const person = open && (people.find((p) => p.user_id === open.user_id) ?? open);
  const hidden = data ? data.total - people.length : 0;

  return (
    <SectionCard title="Find a creator" bodyClassName="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <InputGroup icon={<Search />} className="w-full sm:w-80">
          <Input aria-label="Find a creator" type="search" placeholder="Name, username or Instagram" autoComplete="off" value={text} onChange={(e) => setText(e.target.value)} />
        </InputGroup>
        <SegmentedTabs value={show} onValueChange={(v) => setShow(v as "all" | "gone")}
          tabs={[{ value: "all", label: "Everyone" }, { value: "gone", label: "Link gone", count: data?.gone ?? 0 }]} />
      </div>

      {error && <ErrorBanner message={error} />}
      {!data && !error ? (
        <div className="flex flex-col gap-2">{[1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-14 w-full rounded-xl" />)}</div>
      ) : people.length === 0 ? (
        !error && <p className="py-4 text-sm text-content-soft">{q ? `No creator matches “${q}”.` : show === "gone" ? "Nobody's link is known to be gone. Only creators who have been checked can show here." : "No creator has verified an Instagram yet."}</p>
      ) : (
        <ul className="flex max-h-[30rem] flex-col overflow-y-auto rounded-xl border border-hairline">
          {people.map((p) => {
            const [label, tone] = linkStanding(p);
            return (
              <li key={p.user_id} className="border-b border-hairline last:border-0">
                <button type="button" onClick={() => setOpen(p)} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-surface-muted">
                  <Avatar name={p.name ?? p.username} size="sm" square />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5 font-semibold text-content"><span className="truncate">{p.name || p.username}</span>{p.is_test && <Badge variant="warning" size="sm">Test</Badge>}</span>
                    <span className="block truncate text-xs text-content-muted">@{p.username}{p.instagram_handle ? ` · Instagram @${p.instagram_handle}` : ""}</span>
                    <span className="mt-1 block sm:hidden"><Badge variant={tone} size="sm">{label}</Badge></span>
                  </span>
                  <span className="hidden flex-col items-end gap-1 sm:flex">
                    <Badge variant={tone} size="sm">{label}</Badge>
                    {p.last_checked_at && <span className="text-xs text-content-muted">Checked {ago(p.last_checked_at)}</span>}
                  </span>
                  <ChevronRight className="size-4 shrink-0 text-content-muted" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {hidden > 0 && <p className="text-xs text-content-muted">{nf.format(hidden)} more. Type a name to find them.</p>}

      {person && <PersonCheck key={person.user_id} person={person} mode={mode} isSuper={isSuper} onClose={() => setOpen(null)} onChanged={() => { void load(); onChanged(); }} />}
    </SectionCard>
  );
}

function PersonCheck({ person: p, mode, isSuper, onClose, onChanged }: { person: LinkPerson; mode: string | undefined; isSuper: boolean; onClose: () => void; onChanged: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState("");
  const [found, setFound] = useState<{ found: Found; asked: boolean } | null>(null);
  const [problem, setProblem] = useState("");
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);

  async function run(action: string, done?: string) {
    setBusy(action);
    setProblem("");
    const res = await apiFetch<{ link: { state: string } | null; found: Found | null }>(PATH, { method: "POST", body: JSON.stringify({ username: p.username, action }) });
    setBusy("");
    if (!res.ok || !res.data) return setProblem(res.error ?? "Could not do that");
    setFound(res.data.found ? { found: res.data.found, asked: !!res.data.link } : null);
    if (done) toast.success(done);
    onChanged();
  }

  const [label, tone] = linkStanding(p);
  const words = found && lookWords(found.found, mode, found.asked);
  const on = !!mode && mode !== "off";
  const waiting = !!p.reminded_at && !p.paused_at;

  return (
    <dialog ref={ref} onClose={onClose} onClick={(e) => e.target === e.currentTarget && onClose()} aria-label={`Instagram link of ${p.name || p.username}`}
      className="m-auto max-h-[88vh] w-[min(32rem,94vw)] overflow-hidden rounded-2xl border border-hairline bg-surface-card p-0 text-content shadow-[var(--shadow-pop)] backdrop:bg-black/50 open:flex open:flex-col">
      <div className="flex items-start gap-3 border-b border-hairline p-5">
        <Avatar name={p.name ?? p.username} size="lg" square />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-lg font-bold">{p.name || p.username}</h2>
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-sm text-content-soft">
            <span>@{p.username}</span>
            <Badge variant={tone} size="sm">{label}</Badge>
            {p.is_test && <Badge variant="warning" size="sm">Test account</Badge>}
          </div>
        </div>
        <button type="button" onClick={onClose} aria-label="Close" className="rounded-lg p-2 text-content-muted hover:bg-surface-muted hover:text-content"><X className="size-5" /></button>
      </div>

      <div className="flex min-h-0 flex-col gap-5 overflow-y-auto p-5 text-sm">
        <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
          <Fact label="Instagram">
            {p.instagram_handle ? <a className="inline-flex items-center gap-1 text-brand hover:underline" href={`https://instagram.com/${p.instagram_handle}`} target="_blank" rel="noreferrer">@{p.instagram_handle}<ExternalLink className="size-3.5" /></a> : "None"}
          </Fact>
          <Fact label="Verified">{p.verified_at ? dateOnly(p.verified_at) : "Not verified"}</Fact>
          <Fact label="Last check">{p.last_checked_at ? ago(p.last_checked_at) : "Never"}</Fact>
          <Fact label="Link last seen">{p.last_ok_at ? dateOnly(p.last_ok_at) : p.verified_at ? `${dateOnly(p.verified_at)}, when they verified` : "—"}</Fact>
          {p.missing_since && <Fact label="First found gone">{dateOnly(p.missing_since)}</Fact>}
          {p.paused_at ? <Fact label="On hold since">{dateOnly(p.paused_at)}</Fact> : waiting && <Fact label="Asked for it">{dateOnly(p.reminded_at)}</Fact>}
          {waiting && mode === "pause" && p.pause_on && <Fact label="Verification ends">{dateOnly(p.pause_on)}</Fact>}
          {p.paid_project && <Fact label="Paid project">Running now</Fact>}
        </dl>

        {p.verified_at && <p className="break-all text-content-soft">We look for <span className="font-semibold text-content">{publicProfileUrlDisplay(p.username)}</span> in the links on their Instagram.</p>}

        <div aria-live="polite" className="flex flex-col gap-3 empty:hidden">
          {words && found && (
            <div className={`rounded-xl p-4 ${BOX[words.tone]}`}>
              <p className="font-bold">{words.title}</p>
              <p className="mt-1 text-content">{words.body}</p>
              {found.found.result !== "present" && found.found.reason !== "wrong_account" && (
                <p className="mt-2 break-all text-content">{found.found.links.length ? <>Links there now: {found.found.links.map((l) => l.replace(/^https?:\/\/(www\.)?/, "")).join(", ")}</> : "There are no links on their Instagram now."}</p>
              )}
            </div>
          )}
          {problem && <p role="alert" className="rounded-xl bg-danger-soft p-4 font-semibold text-danger">{problem}</p>}
        </div>

        {!isSuper ? (
          <p className="text-content-soft">Only a super admin can check a creator.</p>
        ) : !p.verified_at ? (
          <p className="text-content-soft">There is no link to look for until they verify their Instagram.</p>
        ) : (
          <>
            <div className="flex flex-col gap-2">
              <Button variant="brand" size="lg" disabled={!!busy} onClick={() => void run("check")}>
                {busy === "check" ? <><Loader2 className="animate-spin" /> Reading their Instagram…</> : found ? "Check again" : "Check now"}
              </Button>
              <p className="text-xs text-content-muted">Reads their Instagram once, for less than one cent.{!on && " It works while the checks are off, and they are not told."}</p>
            </div>
            {on && (waiting || p.paused_at || p.is_test) && (
              <div className="flex flex-wrap gap-2 border-t border-hairline pt-4">
                {waiting && <Button size="sm" variant="surface" disabled={!!busy} onClick={() => void run("extend", "They have a week more.")}>Give a week more</Button>}
                {(waiting || p.paused_at) && <Button size="sm" variant="surface" disabled={!!busy} onClick={() => void run("restore", "Done. They are not being asked any more.")}>{p.paused_at ? "Give verification back" : "Stop asking"}</Button>}
                {p.is_test && <Button size="sm" variant="surface" disabled={!!busy} onClick={() => void run("remove", "Open the app on that account to see the pop-up.")}>Try: link gone</Button>}
                {p.is_test && <Button size="sm" variant="surface" disabled={!!busy} onClick={() => void run("pause", "Open the app on that account to see it.")}>Try: verification ended</Button>}
              </div>
            )}
          </>
        )}
        <Link href={`/dashboard/admin/users/${p.user_id}`} className="w-fit font-semibold text-brand underline-offset-4 hover:underline">Everything about them</Link>
      </div>
    </dialog>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="min-w-0"><dt className="text-xs font-semibold text-content-muted">{label}</dt><dd className="mt-0.5 break-words font-medium text-content">{children}</dd></div>;
}
