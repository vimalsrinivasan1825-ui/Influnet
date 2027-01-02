"use client";

import { useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";
import { INVITE_TEXT, SOURCE_TEXT, START_TEXT, STARS_NOTE, inviteMessage, type BrandInvite, type BrandInvites, type BrandSource } from "@influnet/core";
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

/** "You can start today", on a business's Home until its first request. */
export function BrandStartCard({ waiting }: { waiting: boolean }) {
  const [came, setCame] = useState<BrandSource | null>(null);
  useEffect(() => {
    let live = true;
    void apiFetch<BrandSource>("/api/brand-source").then((r) => live && r.ok && setCame(r.data ?? null));
    return () => { live = false; };
  }, []);
  const creator = came?.creator && !came.sent ? came.creator : null;
  if (creator) {
    return (
      <Card className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center">
        <Avatar name={creator.name} src={creator.avatar_url} size="lg" />
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-semibold text-content">{SOURCE_TEXT.known(creator.name)}</h2>
          <p className="mt-0.5 text-sm text-content-soft">{SOURCE_TEXT.knownNote}</p>
        </div>
        <ButtonLink href={`/dashboard/requests/new?to=${creator.user_id}`} variant="brand" size="xl" className="shrink-0">{SOURCE_TEXT.send}</ButtonLink>
      </Card>
    );
  }
  return (
    <Card className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1">
        <h2 className="text-lg font-semibold text-content">{START_TEXT.title}</h2>
        <p className="mt-0.5 text-sm text-content-soft">{waiting ? START_TEXT.waiting : START_TEXT.ready}</p>
        <ol className="mt-3 space-y-1.5">
          {START_TEXT.steps.map((step, i) => (
            <li key={step} className="flex items-center gap-2.5 text-sm text-content">
              <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-brand-soft text-xs font-bold text-brand">{i + 1}</span>
              {step}
            </li>
          ))}
        </ol>
      </div>
      <ButtonLink href="/dashboard/find-creator" variant="brand" size="xl" className="shrink-0">{START_TEXT.button}</ButtonLink>
    </Card>
  );
}
