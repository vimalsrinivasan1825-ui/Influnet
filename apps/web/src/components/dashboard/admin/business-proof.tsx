"use client";

/**
 * What a business sent to be checked, and what to answer (migration 301). Each file is
 * opened through the server, which writes down who looked and gives a link for a minute.
 */
import { useState } from "react";
import { AlarmClock, BadgeCheck, ExternalLink, Loader2, Wrench, X } from "lucide-react";
import { toast } from "sonner";
import { dueDay, dueState, paperLabel, PROOF_KINDS, PROOF_TEXT, type BusinessCheck, type ProofKind } from "@influnet/core";
import { apiFetch } from "@/lib/api-client";
import { adminDataChanged } from "@/lib/admin-store";
import { ago } from "@/components/dashboard/admin/kit";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";

/** As GET /api/admin/businesses gives it: no numbers, no links, only what is there. */
export type TeamCheck = Omit<BusinessCheck, "details" | "place"> & { place: { added_at: string } | null; asked_at: string | null; asked_count: number };

export function DueBadge({ check }: { check: TeamCheck }) {
  const state = dueState(check.due_at);
  if (check.step !== "sent" || !state) return null;
  return (
    <Badge size="sm" variant={state === "late" ? "danger" : state === "today" ? "warning" : "neutral"}>
      <AlarmClock className="size-3" /> {state === "late" ? "Late" : state === "today" ? "Answer today" : `By ${dueDay(check.due_at)}`}
    </Badge>
  );
}

async function openProof(userId: string, kind: "paper" | "photo" | "place") {
  // Opened first, or the browser blocks it as a pop-up once we come back from the server.
  const tab = window.open("", "_blank");
  const res = await apiFetch<{ url: string; accuracy_m?: number | null }>("/api/admin/businesses/proof", { method: "POST", body: JSON.stringify({ user_id: userId, kind }) });
  if (!res.ok || !res.data) { tab?.close(); return void toast.error(res.error || "Could not open this."); }
  if (!tab) return void toast.error("Your browser blocked the new tab. Allow pop-ups for this page.");
  tab.opener = null;
  tab.location.href = res.data.url;
  if (res.data.accuracy_m && res.data.accuracy_m > 200) toast.info(`The phone was only sure to about ${Math.round(res.data.accuracy_m)} metres.`);
}

export function BusinessProofs({ userId, check, canOpen }: { userId: string; check: TeamCheck; canOpen: boolean }) {
  const [busy, setBusy] = useState("");
  const files = [
    check.paper && { kind: "paper" as const, label: paperLabel(check.paper.type), at: check.paper.added_at },
    check.photo && { kind: "photo" as const, label: "Photo of the shop or office", at: check.photo.added_at },
    check.place && { kind: "place" as const, label: "Office or shop location", at: check.place.added_at },
  ].filter((f) => !!f);
  const typed = [check.done.gst && "GST number", check.done.online && "website or social page", check.email && "confirmed company email"].filter(Boolean);
  return (
    <div className="flex flex-col gap-2 rounded-2xl bg-surface-muted p-3" onClick={(e) => e.stopPropagation()}>
      <p className="text-xs font-semibold text-content-soft">
        {check.step === "sent" ? `Sent ${ago(check.sent_at!)}` : check.step === "fix" ? "Waiting for them to fix this" : files.length || typed.length ? "What they gave so far" : "They have not sent anything yet"}
        {check.step !== "sent" && check.asked_at ? ` · asked ${ago(check.asked_at)}` : ""}
      </p>
      {check.step === "fix" && check.fix_note && <p className="text-sm text-content">“{check.fix_note}”</p>}
      {files.map((f) => (
        <div key={f.kind} className="flex items-center justify-between gap-2 rounded-xl bg-surface-card px-3 py-2">
          <span className="min-w-0 truncate text-sm font-semibold text-content">{f.label}</span>
          {canOpen && (
            <Button variant="surface" size="sm" disabled={!!busy} onClick={async () => { setBusy(f.kind); await openProof(userId, f.kind); setBusy(""); }}>
              {busy === f.kind ? <Loader2 className="animate-spin" /> : <ExternalLink />} Open
            </Button>
          )}
        </div>
      ))}
      {typed.length > 0 && <p className="text-sm text-content-soft">Also gave: {typed.join(", ")}.</p>}
      {!check.enough && <p className="text-sm text-content-soft">Still needs one registration paper, or {check.more === 1 ? "1 more detail" : "any 2 details"}.</p>}
    </div>
  );
}

/** Approve, ask for one fix, or reject with a reason. */
export function BusinessAnswer({ userId, name, check }: { userId: string; name: string; check: TeamCheck }) {
  const [form, setForm] = useState<"fix" | "reject" | null>(null);
  const [note, setNote] = useState("");
  const [kinds, setKinds] = useState<ProofKind[]>([]);
  const [busy, setBusy] = useState(false);
  const sent = check.step === "sent";

  async function send(path: string, method: string, body: object, done: string) {
    setBusy(true);
    const res = await apiFetch(path, { method, body: JSON.stringify(body) });
    setBusy(false);
    if (!res.ok) return void toast.error(res.error || "Not saved.");
    setForm(null);
    setNote("");
    setKinds([]);
    toast.success(done);
    adminDataChanged();
  }
  const decide = (approval_status: "approved" | "rejected") =>
    send("/api/admin/businesses", "PATCH", { user_id: userId, approval_status, reason: note.trim() || undefined, ...(sent ? { sent_at: check.sent_at } : {}) }, `${name} has been told.`);
  const approve = () => {
    const warn = check.enough ? "" : "\n\nThey have not sent enough to show the business is real.";
    if (window.confirm(`Approve ${name}?\n\nThey are told, and can post campaigns.${warn}`)) void decide("approved");
  };

  return (
    <div className="mt-auto flex flex-col gap-3 border-t border-hairline pt-4" onClick={(e) => e.stopPropagation()}>
      {form ? (
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void (form === "fix" ? send("/api/admin/businesses/fix", "POST", { user_id: userId, note: note.trim(), kinds }, `${name} has been asked.`) : decide("rejected"));
          }}
        >
          <label className="text-sm font-semibold text-content" htmlFor={`note-${userId}`}>{form === "fix" ? "What should they change? They read this." : "Why? They read this."}</label>
          <Textarea id={`note-${userId}`} rows={2} required={form === "fix"} minLength={form === "fix" ? 5 : undefined} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder={form === "fix" ? "The photo is not clear. Please send it again." : "The paper is for another company."} />
          {form === "fix" && (
            <fieldset>
              <legend className="mb-1.5 text-xs text-content-muted">They have to send these again</legend>
              <div className="flex flex-wrap gap-2">
                {PROOF_KINDS.map((k) => (
                  <label key={k} className="cursor-pointer rounded-full border border-hairline-strong px-3 py-1.5 text-xs font-semibold has-checked:border-brand has-checked:bg-brand-soft has-checked:text-brand-strong has-focus-visible:ring-2 has-focus-visible:ring-[var(--brand-ring)]">
                    <input type="checkbox" className="sr-only" checked={kinds.includes(k)} onChange={() => setKinds(kinds.includes(k) ? kinds.filter((x) => x !== k) : [...kinds, k])} />{PROOF_TEXT[k].label}
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          <div className="flex gap-2">
            <Button type="submit" size="sm" variant="brand" disabled={busy}>{busy && <Loader2 className="animate-spin" />} {form === "fix" ? "Send" : "Reject"}</Button>
            <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => setForm(null)}>Cancel</Button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" className="bg-ok text-white hover:bg-ok/90" disabled={busy} onClick={approve}>{busy ? <Loader2 className="animate-spin" /> : <BadgeCheck />} Approve</Button>
          <Button variant="surface" size="sm" disabled={busy} onClick={() => setForm("fix")}><Wrench /> Ask for one fix</Button>
          <Button variant="surface" size="sm" className="text-danger" disabled={busy} onClick={() => setForm("reject")}><X /> Reject</Button>
        </div>
      )}
    </div>
  );
}

interface Asked { user_id: string; name: string; left_out?: string; push: string | null; push_reached: boolean; mailed: string | null }

/** Says who would be reached, asks once, then sends. Returns what to tell the person pressing. */
export async function askForMissing(ids: string[], test: boolean): Promise<{ ok: boolean; say: string } | null> {
  const call = async (dry: boolean, some: string[]) => {
    const all: Asked[] = [];
    let room: { left: number; say: string } | null = null;
    for (let i = 0; i < some.length; i += 20) {
      const res = await apiFetch<{ results: Asked[]; mail_left: number | null; no_room: string | null }>("/api/admin/businesses/ask", { method: "POST", body: JSON.stringify({ user_ids: some.slice(i, i + 20), dry, test }) });
      if (!res.ok || !res.data) return { all, room, error: res.error || "Could not ask them." };
      all.push(...res.data.results);
      if (res.data.mail_left != null && res.data.no_room) room = { left: res.data.mail_left, say: res.data.no_room };
    }
    return { all, room, error: null };
  };
  const look = await call(true, ids);
  if (look.error) return { ok: false, say: look.error };
  const go = look.all.filter((r) => !r.left_out);
  const why = Object.entries(look.all.reduce<Record<string, number>>((n, r) => (r.left_out ? { ...n, [r.left_out]: (n[r.left_out] ?? 0) + 1 } : n), {})).map(([k, n]) => `${k}: ${n}`);
  if (!go.length) return { ok: false, say: `Nobody to ask. ${why.join(", ")}.` };
  if (look.room && look.room.left < go.length) return { ok: false, say: look.room.say };
  const left = why.length ? `\n\nLeft out: ${why.join(", ")}.` : "";
  if (!window.confirm(`Ask ${go.length === 1 ? go[0]!.name : `${go.length} businesses`} for what is missing?\n\nEach one gets a notification and, if they allow it, an email. This cannot be taken back.${left}`)) return null;
  const sent = await call(false, go.map((r) => r.user_id));
  const told = sent.all.filter((r) => !r.left_out);
  const say = `Asked ${told.length}. Phone notification reached ${told.filter((r) => r.push_reached).length}, email sent to ${told.filter((r) => r.mailed === "sent").length}.`;
  return { ok: !sent.error, say: sent.error ? `${say} Then it stopped: ${sent.error}` : say };
}
