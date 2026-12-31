"use client";

/**
 * One creator in "First collab & nudges", beside the list: how to reach them,
 * who has them, what was said, and their collab. Everything saved here is also in
 * their history, and calls are in Call tracking too.
 */
import * as React from "react";
import Link from "next/link";
import { Mail, MessageCircle, Phone, X } from "lucide-react";
import {
  collabLetter, collabQuestion, indiaDay, LANGUAGES, LATER_REASONS, REEL_CHECK_TEXT, reelIdea, type FirstCollab, type FirstCollabTerms, type ReelCheck,
} from "@influnet/core";
import { apiFetch } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import { Avatar } from "@/components/ui/avatar";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge, Button, Input, ago, dateOnly, dateTime, nf, useInsight } from "@/components/dashboard/admin/kit";
import { Labeled, Select } from "@/components/dashboard/admin/form";
import { Linked } from "@/components/dashboard/admin/linked";

export type Tone = "success" | "warning" | "neutral" | "danger" | "info";
export const STATUS: Record<string, string> = { offered: "Asked", accepted: "Said yes", planned: "Planned", counting: "Reel is up", won: "Won", missed: "Missed" };
/** push_reach() in migration 248. */
export const REACH: Record<string, { label: string; tone: Tone; why: string }> = {
  on: { label: "Yes", tone: "success", why: "Notifications are on for their phone." },
  signed_out: { label: "No, logged out", tone: "warning", why: "They logged out of the app, so notifications can't reach them." },
  gone: { label: "No, app removed", tone: "danger", why: "The app is no longer on their phone, so notifications can't reach them." },
  off: { label: "No, turned off", tone: "warning", why: "They turned notifications off." },
  none: { label: "No phone", tone: "danger", why: "No phone was ever registered. They may only use the website, or never allowed notifications." },
};
export const reasonLabel = (k: string | null) => LATER_REASONS.find((r) => r.key === k)?.label ?? "No reason given";

const CALL: Record<string, string> = {
  connected: "Spoke to them", converted: "They said yes", call_back: "Asked us to call back", no_answer: "No answer", busy: "Busy", not_interested: "Not interested", wrong_number: "Wrong number",
};
const MESSAGE: Record<string, string> = { sent: "Message sent", replied: "They replied", not_interested: "Not interested" };
const CHANNEL: Record<string, string> = { call: "Call", whatsapp: "WhatsApp", instagram: "Instagram", email: "Email", note: "Note" };
const RESULT_TONE: Record<string, Tone> = {
  connected: "success", converted: "success", replied: "success", call_back: "warning", no_answer: "neutral", busy: "neutral", sent: "info", not_interested: "danger", wrong_number: "danger",
};
const resultText = (channel: string, result: string) => (channel === "call" ? CALL[result] : channel === "email" ? "Email sent" : MESSAGE[result]) ?? result;

/** The last thing the team did, for the list. */
export function LastContact({ row: r }: { row: any }) {
  if (!r.contact_at) return <span className="text-content-muted">Not contacted</span>;
  return (
    <div className="whitespace-nowrap">
      <Badge size="sm" variant={RESULT_TONE[r.contact_result] ?? "neutral"}>{resultText(r.contact_channel, r.contact_result)}</Badge>
      <p className="mt-0.5 text-xs text-content-muted">{CHANNEL[r.contact_channel]}, {ago(r.contact_at)}</p>
    </div>
  );
}

export const speaks = (r: any): string[] => (r.language ? [r.language] : Array.isArray(r.languages) ? r.languages : []);

/** For wa.me: digits only, with India's code when there is none. Null for a hidden or odd number. */
export function whatsappNumber(phone: unknown): string | null {
  if (typeof phone !== "string" || !/^\+?[\d\s()-]{10,20}$/.test(phone)) return null;
  const digits = phone.replace(/\D/g, "").replace(/^0+/, "");
  return digits.length === 10 ? `91${digits}` : digits.length >= 11 ? digits : null;
}

const EVENT: Record<string, (d: string | null) => string> = {
  open: (d) => `Opened ${d === "chat" ? "the chat" : d === "help" ? "Talk to our team" : "the collab"}`,
  question: (d) => `Asked: ${collabQuestion(d ?? "")?.q ?? d}`,
  later: (d) => `Put it off: ${reasonLabel(d)}`,
  accept: () => "Said yes", plan: (d) => `Planned the reel (${d})`, link: () => "Sent the reel link", check: (d) => `Reel read: ${d}`,
  views: (d) => `Sent views: ${nf.format(Number(d) || 0)}`, retry: () => "Started a second try", help: (d) => `Asked our team to ${d === "call" ? "call" : "write"}`,
  result: (d) => `Checked: ${d}`, sent: (d) => `We sent: ${d ?? "a reminder"}`,
  team_note: () => "Note",
  ...Object.fromEntries(["call", "whatsapp", "instagram", "email"].map((c) => [`team_${c}`, (d: string | null) => (c === "email" ? "Email sent" : `${CHANNEL[c]}: ${resultText(c, d ?? "")}`)])),
};

export type Act = (body: Record<string, unknown>, done: string) => Promise<{ ok: boolean; text: string }>;
const AREA = "w-full rounded-lg border border-hairline-strong bg-surface-card px-3 py-2 text-sm font-normal text-content placeholder:text-content-muted focus:border-brand focus:outline-none focus:ring-2 focus:ring-[var(--brand-ring)]";
const LINK = "font-semibold text-brand underline-offset-4 hover:underline";
const ACTION = "inline-flex h-10 items-center gap-2 rounded-lg border border-hairline-strong bg-surface-card px-4 text-sm font-semibold text-content hover:bg-surface-muted [&_svg]:size-4";

export function CollabPerson({ first, canManage, act, onClose }: { first: any; canManage: boolean; act: Act; onClose: () => void }) {
  const id: string = first.user_id;
  const ref = React.useRef<HTMLDialogElement>(null);
  React.useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);
  // Asked for by id, so the panel stays right when they drop out of the list's filter.
  const { data, reload } = useInsight<any>("first_collab", null, { search: id, limit: 1 });
  const r = data?.rows?.[0] ?? first;
  const [history, setHistory] = React.useState<any[] | null>(null);
  const [msg, setMsg] = React.useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = React.useState(false);
  const load = React.useCallback(async () => {
    const res = await apiFetch<any>(`/api/admin/first-collab?user_id=${id}`);
    if (res.ok) setHistory(res.data?.rows ?? []);
  }, [id]);
  React.useEffect(() => { void load(); }, [load]);

  const save = async (body: Record<string, unknown>, done: string) => {
    if (busy) return false;
    setBusy(true);
    setMsg(null);
    const res = await act(body, done);
    setBusy(false);
    setMsg(res);
    if (res.ok) { reload(); void load(); }
    return res.ok;
  };
  const one = (body: Record<string, unknown>, done: string) => save({ ...body, user_id: id }, done);
  const letter = data?.settings ? collabLetter(r as FirstCollab, data.settings as FirstCollabTerms, r.name) : null;

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === e.currentTarget && onClose()}
      aria-label={`${r.name || "Creator"}, first collab`}
      className="m-0 ml-auto h-dvh max-h-dvh w-[min(38rem,100vw)] max-w-none overflow-hidden border-l border-hairline bg-surface-card p-0 text-content shadow-[var(--shadow-pop)] backdrop:bg-black/50 open:flex open:flex-col"
    >
      <div className="flex items-start gap-3 border-b border-hairline p-4 sm:p-5">
        <Avatar name={r.name} size="lg" square />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-lg font-bold">{r.name || "Creator"}</h2>
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-sm text-content-soft">
            <Badge size="sm" variant="info">{STATUS[r.status]}</Badge>
            <span>{nf.format(r.followers)} followers</span>
            <Link href={`/dashboard/admin/users/${id}`} target="_blank" className={LINK}>Open account</Link>
          </div>
        </div>
        <button type="button" onClick={onClose} aria-label="Close" className="rounded-lg p-2 text-content-muted hover:bg-surface-muted hover:text-content"><X className="size-5" /></button>
      </div>
      {msg && <p role="status" className={cn("border-b border-hairline px-5 py-3 text-sm font-semibold", msg.ok ? "bg-surface-muted text-content" : "bg-danger-soft text-danger")}>{msg.text}</p>}

      <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto p-4 text-sm sm:p-5">
        <Reach r={r} canManage={canManage} busy={busy} letter={letter} one={one} email={(words) => save({ action: "email", user_ids: [id], ...words }, "Email sent.")} />
        {canManage && <Outcome key={r.contact_at ?? "none"} busy={busy} one={one} />}
        {data ? <Owner r={r} team={data.team ?? []} canManage={canManage} busy={busy} save={save} /> : <Skeleton className="h-16 w-full rounded-xl" />}
        <Collab r={r} canManage={canManage} busy={busy} one={one} onReset={onClose} />

        <Part title="Everything they did and were sent">
          {!history ? <Skeleton className="h-24 w-full rounded-xl" /> : history.length === 0 ? <p className="text-content-muted">Nothing yet.</p> : (
            <ul className="divide-y divide-hairline">
              {history.map((h, i) => (
                <li key={i} className="flex justify-between gap-4 py-2">
                  <div className="min-w-0">
                    <p className={cn("text-content", h.kind.startsWith("team_") && "font-semibold")}>
                      {(EVENT[h.kind] ?? ((d) => `${h.kind} ${d ?? ""}`))(h.detail)}
                      {h.kind === "sent" && <span className="text-content-muted">{h.opened_at ? " (tapped)" : h.returned_at ? " (came back)" : ""}</span>}
                    </p>
                    {h.note && <p className="whitespace-pre-line text-content-soft [overflow-wrap:anywhere]">{h.note}</p>}
                    {(h.push || h.by_name) && <p className="text-xs text-content-muted">{h.push || `By ${h.by_name}`}</p>}
                  </div>
                  <span className="shrink-0 text-xs text-content-muted">{dateTime(h.at)}</span>
                </li>
              ))}
            </ul>
          )}
        </Part>
      </div>
    </dialog>
  );
}

function Part({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="flex flex-col gap-3"><h3 className="text-base font-bold">{title}</h3>{children}</section>;
}

type One = (body: Record<string, unknown>, done: string) => Promise<boolean>;

function Reach({ r, canManage, busy, letter, one, email }: { r: any; canManage: boolean; busy: boolean; letter: { title: string; body: string } | null; one: One; email: (words: { title: string; body: string }) => Promise<boolean> }) {
  const [writing, setWriting] = React.useState(false);
  const [title, setTitle] = React.useState("");
  const [body, setBody] = React.useState("");
  const phone = r.help_phone || r.phone;
  const wa = whatsappNumber(phone);
  const handle = typeof r.instagram_handle === "string" ? r.instagram_handle.replace(/^@/, "") : "";
  const known = speaks(r);
  const text = letter ? `${letter.body} ${window.location.origin}/dashboard/first-collab` : "";
  return (
    <Part title="Reach them">
      {r.help_id && (
        <div className="rounded-xl bg-surface-muted p-3">
          <p className="font-semibold">{r.help_way === "call" ? `They asked for a call${r.help_time ? `, best in the ${r.help_time}` : ""}` : "They asked us to write to them in the app"}</p>
          <p className="text-content-soft">Asked {ago(r.help_at)}.{r.help_reason ? ` ${reasonLabel(r.help_reason)}.` : ""}{r.help_note ? ` “${r.help_note}”` : ""}</p>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            {r.ticket_id && <Link className={LINK} href="/dashboard/admin/support">Answer in Support</Link>}
            {canManage && r.help_way !== "call" && <Button variant="surface" size="lg" disabled={busy} onClick={() => void one({ action: "help_done" }, "Marked as answered.")}>We answered them</Button>}
          </div>
        </div>
      )}
      {r.call_back_on && <p className="font-semibold">Call back on {dateOnly(r.call_back_on)}</p>}

      <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
        <Fact label="Speaks">
          {known.length ? known.join(", ") : <span className="text-content-muted">They did not say</span>}
          {canManage && (
            <div className="mt-1"><Select compact all={r.language ? "Use their own answer" : "Set the language…"} aria-label="Language to speak" value={r.language ?? ""} disabled={busy}
              options={Object.fromEntries([...new Set([...LANGUAGES, ...known])].map((l) => [l, l]))}
              onChange={(v) => void one({ action: "language", language: v || null }, v ? `Saved. Speak ${v} with them.` : "Saved.")} /></div>
          )}
        </Fact>
        <Fact label="City">{r.location || "—"}</Fact>
        <Fact label="Phone number"><Linked field="phone" value={phone} /></Fact>
        <Fact label="Email"><Linked field="email" value={r.email} /></Fact>
        <Fact label="Last used Influnet">{r.last_active_at ? ago(r.last_active_at) : "—"}</Fact>
        <Fact label="Can notifications reach them?">{REACH[r.reach] ? <><Badge size="sm" variant={REACH[r.reach].tone}>{REACH[r.reach].label}</Badge><span className="mt-1 block text-xs text-content-soft">{REACH[r.reach].why}</span></> : "—"}</Fact>
      </dl>

      <div className="flex flex-wrap gap-2">
        {wa && <a className={ACTION} href={`tel:+${wa}`}><Phone /> Call</a>}
        {wa && <a className={ACTION} href={`https://wa.me/${wa}${text ? `?text=${encodeURIComponent(text)}` : ""}`} target="_blank" rel="noopener noreferrer"><MessageCircle /> WhatsApp</a>}
        {handle && <a className={ACTION} href={`https://www.instagram.com/${encodeURIComponent(handle)}/`} target="_blank" rel="noopener noreferrer">Instagram</a>}
        {canManage && letter && <Button variant="surface" size="xl" aria-expanded={writing} onClick={() => { setTitle(letter.title); setBody(letter.body); setWriting((v) => !v); }}><Mail /> Email</Button>}
      </div>
      {wa && canManage && <p className="text-xs text-content-muted">WhatsApp opens on your own phone or computer with a message ready. Save below what came of it.</p>}
      {writing && (
        <form className="flex flex-col gap-3 rounded-xl border border-hairline p-3" onSubmit={(e) => { e.preventDefault(); void email({ title: title.trim(), body: body.trim() }).then((ok) => ok && setWriting(false)); }}>
          <Labeled label="Subject"><Input value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} /></Labeled>
          <Labeled label="Message"><textarea rows={5} maxLength={2000} className={AREA} value={body} onChange={(e) => setBody(e.target.value)} /></Labeled>
          <div className="flex gap-2">
            <Button type="submit" variant="brand" size="xl" disabled={busy || title.trim().length < 3 || body.trim().length < 10}>{busy ? "Sending…" : "Send email"}</Button>
            <Button variant="surface" size="xl" onClick={() => setWriting(false)}>Cancel</Button>
          </div>
        </form>
      )}
    </Part>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="min-w-0"><dt className="text-xs font-semibold text-content-muted">{label}</dt><dd className="mt-0.5 [overflow-wrap:anywhere]">{children}</dd></div>;
}

/** What came of a call or a message. */
function Outcome({ busy, one }: { busy: boolean; one: One }) {
  const [channel, setChannel] = React.useState("call");
  const [result, setResult] = React.useState("");
  const [note, setNote] = React.useState("");
  const [day, setDay] = React.useState("");
  const options = channel === "call" ? CALL : MESSAGE;
  const ready = channel === "note" ? !!note.trim() : !!result && (result !== "call_back" || !!day);
  const save = () => one({ action: "contact", channel, result: channel === "note" ? undefined : result, note: note.trim() || undefined, call_back_on: (channel === "call" && day) || undefined },
    channel === "note" ? "Note saved." : ["connected", "converted", "not_interested", "replied"].includes(result) && !day ? "Saved. They are off the list to contact." : "Saved.");
  const pick = (list: Record<string, string>, value: string, set: (v: string) => void, label: string) => (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2">
      {Object.entries(list).map(([k, v]) => (
        <button key={k} type="button" aria-pressed={value === k} onClick={() => set(k)}
          className={cn("min-h-9 rounded-full border px-3.5 text-sm font-semibold", value === k ? "border-brand bg-brand-soft text-brand-strong" : "border-hairline-strong text-content-soft hover:bg-surface-muted")}>{v}</button>
      ))}
    </div>
  );
  return (
    <Part title="Write down what happened">
      {pick({ call: "Called", whatsapp: "WhatsApp", instagram: "Instagram", note: "Just a note" }, channel, (v) => { setChannel(v); setResult(""); setDay(""); }, "How")}
      {channel !== "note" && pick(options, result, setResult, "What came of it")}
      {channel === "call" && result && !["converted", "not_interested", "wrong_number"].includes(result) && (
        <Labeled label={result === "call_back" ? "Call back on" : "Call back on (optional)"} className="max-w-52"><Input type="date" min={indiaDay()} max={indiaDay(365)} value={day} onChange={(e) => setDay(e.target.value)} /></Labeled>
      )}
      <textarea aria-label="Note" rows={2} maxLength={2000} className={AREA} placeholder={channel === "note" ? "What should the next person know?" : "What did they say? (optional)"} value={note} onChange={(e) => setNote(e.target.value)} />
      <Button variant="brand" size="xl" className="self-start" disabled={busy || !ready} onClick={() => void save()}>Save</Button>
    </Part>
  );
}

function Owner({ r, team, canManage, busy, save }: { r: any; team: { id: string; name: string; open: number }[]; canManage: boolean; busy: boolean; save: One }) {
  const options = Object.fromEntries(team.map((m) => [m.id, `${m.name} (${m.open} open)`]));
  if (r.assigned_to && !options[r.assigned_to]) options[r.assigned_to] = `${r.assigned_name ?? "Team member"} (no access now)`;
  return (
    <Part title="Who looks after them">
      {canManage ? (
        <Select all="Nobody yet" aria-label="Who looks after them" value={r.assigned_to ?? ""} options={options} disabled={busy}
          onChange={(v) => void save({ action: "assign", user_ids: [r.user_id], to: v || null }, v ? `Given to ${team.find((m) => m.id === v)?.name}. It is on their to-do list.` : "Given to nobody.")} />
      ) : <p>{r.assigned_name ?? "Nobody yet"}</p>}
      {r.assigned_to && <p className="text-content-soft">{r.done_at ? `Finished ${ago(r.done_at)}.` : `Since ${dateOnly(r.assigned_at)}.`}</p>}
    </Part>
  );
}

function Collab({ r, canManage, busy, one, onReset }: { r: any; canManage: boolean; busy: boolean; one: One; onReset: () => void }) {
  const [views, setViews] = React.useState(String(r.proof_views ?? ""));
  const [note, setNote] = React.useState("");
  return (
    <Part title="Their collab">
      <p>{STATUS[r.status]}. Goal {nf.format(r.goal_views)} views, counted {nf.format(r.views)}.{r.idea ? ` Idea: ${reelIdea(r.idea)?.title}, on ${dateOnly(r.post_on)}.` : ""}{r.count_until ? ` Counting until ${dateOnly(r.count_until)}.` : ""}</p>
      <p className="text-content-soft">Looked {nf.format(r.opens)} times, asked {nf.format(r.questions)} questions.{r.last_reason ? ` Last reason for waiting: ${reasonLabel(r.last_reason)}.` : ""}</p>
      {r.reel_url && <p><a className={LINK} href={r.reel_url} target="_blank" rel="noopener noreferrer">Open the reel</a></p>}
      {r.reel_checks && <ul>{(r.reel_checks as ReelCheck[]).map((k) => <li key={k.key}>{k.ok === null ? `Please check: ${REEL_CHECK_TEXT[k.key].name}` : k.ok ? REEL_CHECK_TEXT[k.key].good : REEL_CHECK_TEXT[k.key].bad}</li>)}</ul>}
      {r.reward_manual && canManage && <Button variant="brand" size="xl" className="self-start" disabled={busy} onClick={() => void one({ action: "reward_done" }, "Marked as done.")}>I added their free Pro</Button>}
      {r.proof_status === "pending" && (
        <div className="flex flex-col gap-3 rounded-xl border border-hairline p-3">
          <p className="font-semibold">They say {nf.format(r.proof_views ?? 0)} views</p>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <a href={r.proof_url} target="_blank" rel="noopener noreferrer"><img src={r.proof_url} alt="Screenshot of their reel insights" className="max-h-72 rounded-lg border border-hairline" /></a>
          {canManage && <>
            <Labeled label="Views on the screenshot"><Input inputMode="numeric" value={views} onChange={(e) => setViews(e.target.value.replace(/\D/g, ""))} /></Labeled>
            <Button variant="brand" size="xl" className="self-start" disabled={busy || !views} onClick={() => void one({ action: "review", ok: true, views: Number(views) }, "Saved. They have been told.")}>{Number(views) >= r.goal_views ? "Confirm, and give free Pro" : "Confirm these views"}</Button>
            <Labeled label="Or say what is wrong with it"><Input maxLength={300} value={note} placeholder="The number is cut off" onChange={(e) => setNote(e.target.value)} /></Labeled>
            <Button variant="surface" size="xl" className="self-start" disabled={busy || !note.trim()} onClick={() => void one({ action: "review", ok: false, note: note.trim() }, "Sent back to them.")}>Ask for another screenshot</Button>
          </>}
        </div>
      )}
      {canManage && (
        <div className="flex flex-wrap gap-2">
          {r.status !== "won" && r.status !== "missed" && <Button variant="surface" size="lg" disabled={busy} onClick={() => void one({ action: "nudge", about: "collab" }, "Sent.")}>Notify about the collab</Button>}
          <Button variant="surface" size="lg" disabled={busy} onClick={() => void one({ action: "nudge" }, "Sent.")}>Send today&apos;s reminder</Button>
          {r.is_test && <Button variant="surface" size="lg" disabled={busy} onClick={() => { if (window.confirm("Start this test account again from nothing?")) void one({ action: "reset" }, "Reset.").then((ok) => ok && onReset()); }}>Start again</Button>}
        </div>
      )}
    </Part>
  );
}
