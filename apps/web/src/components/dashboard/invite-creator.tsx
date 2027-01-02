"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Check, Copy } from "lucide-react";
import { INVITE_TEXT, SOURCE_TEXT, START_TEXT, STARS_NOTE, brandStartSteps, inviteMessage, type BrandInvite, type BrandInvites, type BrandSource } from "@influnet/core";
import { apiFetch } from "@/lib/api-client";
import { Avatar } from "@/components/ui/avatar";
import { Button, ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

/** A search that found nobody: invite them (migration 303). The server says who can be. */
export function InviteCard({ handle }: { handle: string }) {
  const [invite, setInvite] = useState<BrandInvite | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function make() {
    setBusy(true);
    setProblem(null);
    const res = await apiFetch<{ invite: BrandInvite }>("/api/brand-invites", { method: "POST", body: JSON.stringify({ q: handle }) });
    setBusy(false);
    if (res.ok && res.data) setInvite(res.data.invite);
    else setProblem(res.error || "That did not go through. Please try again.");
  }

  return (
    <Card className="p-6 text-center">
      <h2 className="break-words text-lg font-semibold text-content">{INVITE_TEXT.title(handle)}</h2>
      <p className="mx-auto mt-2 max-w-md text-sm text-content-soft">{INVITE_TEXT.body}</p>
      {invite ? (
        <div className="mt-5 space-y-3">
          <p className="break-words rounded-2xl bg-surface-muted p-4 text-left text-sm text-content">{inviteMessage(invite)}</p>
          <ShareButtons invite={invite} />
          <p className="text-xs text-content-muted">Send it to them on Instagram or WhatsApp. {INVITE_TEXT.waiting.replace("Invited. ", "")}</p>
        </div>
      ) : (
        <Button size="xl" className="mt-5" disabled={busy} onClick={() => void make()}>{busy ? "One moment…" : INVITE_TEXT.button}</Button>
      )}
      {problem && <p role="alert" className="mt-3 text-sm text-danger">{problem}</p>}
      <p className="mt-4 text-xs text-content-muted">Check the spelling first. {STARS_NOTE}</p>
    </Card>
  );
}

function ShareButtons({ invite, small }: { invite: BrandInvite; small?: boolean }) {
  const [copied, setCopied] = useState(false);
  const text = inviteMessage(invite);
  return (
    <div className="flex flex-wrap justify-center gap-2">
      <Button
        size={small ? "sm" : "xl"}
        variant={small ? "outline" : undefined}
        onClick={() => void navigator.clipboard.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); }, () => {})}
      >
        {copied ? <Check className="size-4" /> : <Copy className="size-4" />} {copied ? "Copied" : "Copy message"}
      </Button>
      {!small && <ButtonLink href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer" variant="outline" size="xl">WhatsApp</ButtonLink>}
    </div>
  );
}

/** Draws nothing until somebody was invited. */
export function InvitedCreators() {
  const [data, setData] = useState<BrandInvites | null>(null);
  useEffect(() => {
    void apiFetch<BrandInvites>("/api/brand-invites").then((res) => { if (res.ok && res.data) setData(res.data); });
  }, []);
  if (!data?.invites.length) return null;
  return (
    <section aria-label="Creators you invited">
      <div className="mb-2 flex items-center justify-between px-1">
        <h2 className="text-sm font-semibold text-content">Creators you invited</h2>
        {data.stars > 0 && <span className="text-xs text-content-soft">{data.stars} stars</span>}
      </div>
      <Card className="divide-y divide-hairline overflow-hidden p-0">
        {data.invites.map((i) => (
          <div key={i.id} className="flex items-center gap-3 px-4 py-3">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-content">{i.creator?.name ?? `@${i.handle}`}</p>
              <p className="text-xs text-content-muted">{i.creator ? INVITE_TEXT.joined : i.joined_at ? "Joined" : INVITE_TEXT.waiting}</p>
            </div>
            {i.creator ? <ButtonLink size="sm" href={`/dashboard/requests/new?to=${i.creator.user_id}`}>Send request</ButtonLink> : i.joined_at ? null : <ShareButtons invite={i} small />}
          </div>
        ))}
      </Card>
    </section>
  );
}

/** A business's first steps, on its Home until the first project. The request is the one that counts. */
export function BrandStartCard({ waiting }: { waiting: boolean }) {
  const [came, setCame] = useState<BrandSource | null>(null);
  useEffect(() => {
    let live = true;
    void apiFetch<BrandSource>("/api/brand-source").then((r) => live && r.ok && setCame(r.data ?? null));
    return () => { live = false; };
  }, []);
  const { steps, done, title, note } = brandStartSteps(came);
  const sent = done > 2;
  const creator = sent ? null : came?.creator ?? null;
  const status = came?.request?.status;
  const find = { href: "/dashboard/find-creator", label: START_TEXT.button as string };
  const next = !sent
    ? creator ? { href: `/dashboard/requests/new?to=${creator.user_id}`, label: SOURCE_TEXT.send as string } : find
    : status === "accepted" ? { href: "/dashboard/messages", label: "Open the chat" }
      : status === "declined" || status === "cancelled" ? find
        : { href: "/dashboard/requests", label: "See your request" };
  return (
    <Card className="p-5">
      <div className="flex items-center gap-4">
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-semibold text-content">{title}</h2>
          <p className="mt-0.5 text-sm text-content-soft">{note ?? (waiting ? START_TEXT.waiting : START_TEXT.ready)}</p>
        </div>
        {creator && <Avatar name={creator.name} src={creator.avatar_url} size="lg" />}
      </div>
      <div className="mt-4 flex items-center gap-3">
        <div className="flex flex-1 gap-1.5" aria-hidden>
          {steps.map((s) => <span key={s.key} className={`h-1.5 flex-1 rounded-full transition-colors duration-500 ${s.state === "done" ? "bg-brand" : "bg-surface-muted"}`} />)}
        </div>
        <span className="text-xs font-bold text-content-muted">{done} of {steps.length}</span>
      </div>
      <ol className="mt-3 grid gap-1 sm:grid-cols-2">
        {steps.map((s, i) => {
          const row = (
            <>
              <span className={`flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ${s.state === "done" ? "bg-brand text-white" : s.state === "now" ? "border-2 border-brand text-brand" : "border-2 border-hairline text-content-muted"}`}>
                {s.state === "done" ? <Check className="size-4" strokeWidth={3} aria-label="Done" /> : i + 1}
              </span>
              <span className="min-w-0 flex-1">
                <span className={`block text-sm ${s.state === "now" ? "font-semibold text-content" : "text-content-soft"}`}>{s.title}</span>
                {s.key !== "account" && s.state !== "later" && <span className="block text-xs text-content-muted">{s.note}</span>}
              </span>
            </>
          );
          return (
            <li key={s.key}>
              {s.state === "now"
                ? <Link href={next.href} className="flex min-h-12 items-center gap-3 rounded-2xl bg-brand-soft px-3 py-2 transition-opacity hover:opacity-80">{row}</Link>
                : <div className="flex min-h-12 items-center gap-3 px-3 py-2">{row}</div>}
            </li>
          );
        })}
      </ol>
      <ButtonLink href={next.href} variant={sent ? "outline" : "brand"} size="xl" className="mt-4 w-full sm:w-auto">{next.label}</ButtonLink>
    </Card>
  );
}
