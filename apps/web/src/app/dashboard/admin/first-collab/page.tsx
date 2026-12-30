"use client";

/**
 * The first collab with Influnet, and the daily reminders: the two switches, who
 * is interested and who is stuck, who to call, screenshots to check, and which
 * reminders bring people back.
 */
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Rocket } from "lucide-react";
import { collabQuestion, LATER_REASONS, REEL_CHECK_TEXT, reelIdea, type ReelCheck } from "@influnet/core";
import { apiFetch } from "@/lib/api-client";
import { useAdminAccess } from "@/lib/hooks/use-admin-tier";
import { AdminPage, Badge, Button, DataTable, FunnelBars, Input, KpiRow, SectionCard, ago, dateOnly, dateTime, nf, useInsight } from "@/components/dashboard/admin/kit";
import { Labeled, SearchBox, Select } from "@/components/dashboard/admin/form";

type Mode = "off" | "test" | "everyone";
const MODES: Record<Mode, string> = { off: "Off", test: "Test accounts only", everyone: "Everyone" };
const STATUS: Record<string, string> = { offered: "Asked", accepted: "Said yes", planned: "Planned", counting: "Reel is up", won: "Won", missed: "Missed" };
const INTEREST: Record<string, { label: string; tone: "success" | "warning" | "neutral" | "danger" | "info" }> = {
  started: { label: "Started", tone: "success" },
  interested: { label: "Interested", tone: "info" },
  help: { label: "Wants help", tone: "warning" },
  looked: { label: "Looked once", tone: "neutral" },
  pushed_back: { label: "Keeps putting it off", tone: "danger" },
  unopened: { label: "Not opened", tone: "neutral" },
};
const FILTERS = { proof: "Screenshots to check", help: "Wants our team", ...STATUS, interested: "Interested, not started", pushed_back: "Keeps putting it off", unopened: "Not opened", unreachable: "Phone can't be reached" };
/** push_reach() in migration 248. */
const REACH: Record<string, { label: string; tone: "success" | "warning" | "danger"; why: string }> = {
  on: { label: "Yes", tone: "success", why: "Notifications are on for their phone." },
  signed_out: { label: "No, logged out", tone: "warning", why: "They logged out of the app, so notifications can't reach them." },
  gone: { label: "No, app removed", tone: "danger", why: "The app is no longer on their phone, so notifications can't reach them." },
  off: { label: "No, turned off", tone: "warning", why: "They turned notifications off." },
  none: { label: "No phone", tone: "danger", why: "No phone was ever registered. They may only use the website, or never allowed notifications." },
};
const reasonLabel = (k: string | null) => LATER_REASONS.find((r) => r.key === k)?.label ?? "No reason given";
const SENT: Record<string, string> = {
  collab_offer: "The first request", collab_offered: "Request still open", collab_accepted: "Pick an idea", collab_tomorrow: "Reel day is tomorrow", collab_today: "Reel day",
  collab_late: "Send the link", collab_counting: "Send your views", collab_final: "Final views", result_won: "Won", result_missed: "Missed", views_updated: "Views updated",
  views_rejected: "New screenshot needed", request: "A brand is waiting", turn: "Your move on a project", unread: "Unread messages", applicants: "Creators applied",
  streak: "Keep your streak", star: "Today's star", viewed: "Profile views", campaigns: "Open campaigns", verify: "Verify Instagram", setup: "Finish your profile", portfolio: "Add a work",
};

export default function FirstCollabAdminPage() {
  const { access } = useAdminAccess();
  const isSuper = access?.tier === "super";
  const canManage = isSuper || access?.permissions?.first_collab === "manage";
  const [filter, setFilter] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState<string | null>(null);
  const [msg, setMsg] = useState("");
  const { data, loading, error, reload } = useInsight<any>("first_collab", null, { filter, search: query, limit: 50, offset: page * 50 });
  const f = data?.funnel ?? {};
  const w = data?.waiting ?? {};
  const row = data?.rows?.find((r: any) => r.user_id === open);

  const send = async (method: "PATCH" | "POST", body: Record<string, unknown>, done: string): Promise<boolean> => {
    setMsg(body.action === "start" || body.action === "nudge" ? "Sending, and checking whether their phone got it…" : "");
    const res = await apiFetch<any>("/api/admin/first-collab", { method, body: JSON.stringify(body) });
    setMsg(res.ok ? (res.data?.push ? `“${res.data.outcome}”. ${res.data.push}` : done) : res.error || "That did not work.");
    if (res.ok) reload();
    return res.ok;
  };

  return (
    <AdminPage eyebrow="Engagement" title="First collab & nudges" subtitle="Influnet's own collab, and the daily reminders" icon={<Rocket />} error={error}
      actions={<Button variant="surface" size="lg" onClick={reload}>Refresh</Button>}>
      {data?.settings && <Switches data={data} isSuper={isSuper} send={send} />}
      {msg && (
        <p role="status" className="fixed inset-x-4 bottom-4 z-50 mx-auto flex max-w-xl items-start justify-between gap-4 rounded-lg bg-content px-4 py-3 text-sm font-semibold text-surface-card shadow-lg">
          {msg}<button type="button" className="shrink-0 underline underline-offset-4" onClick={() => setMsg("")}>Close</button>
        </p>
      )}

      <KpiRow loading={loading} columns={4} items={[
        { label: "Screenshots to check", value: nf.format(w.proof ?? 0), tone: w.proof ? "warning" : "success" },
        { label: "Want our team", value: nf.format(w.help ?? 0), tone: w.help ? "warning" : "success" },
        { label: "Free Pro to add by hand", value: nf.format(w.reward ?? 0), tone: w.reward ? "warning" : "success", hint: "They already pay by autopay" },
        { label: "Interested, not started", value: nf.format(data?.interest?.interested ?? 0), tone: "info" },
      ]} />

      {canManage && <StartForm send={send} />}
      {row && <Person key={row.user_id} row={row} canManage={canManage} send={send} onClose={() => setOpen(null)} />}

      <SectionCard eyebrow={`${nf.format(data?.total ?? 0)} creators`} title="Creators" bodyClassName="px-0 sm:px-0"
        action={<div className="flex flex-wrap items-center gap-2">
          <SearchBox placeholder="Name, username or email…" onSearch={(q) => { setPage(0); setQuery(q); }} />
          <Select compact all="Everyone" aria-label="Show" value={filter} options={FILTERS} onChange={(v) => { setFilter(v); setPage(0); }} />
        </div>}>
        <DataTable loading={loading} rows={data?.rows ?? []} total={data?.total} page={page} onPage={setPage} onRowClick={(r: any) => setOpen(r.user_id)}
          columns={[
            { key: "name", label: "Creator", render: (r: any) => (
              <div className="min-w-0">
                <p className="flex items-center gap-1.5 font-semibold text-content"><span className="truncate">{r.name || "—"}</span>{r.is_test && <Badge size="sm" variant="neutral">Test</Badge>}</p>
                <p className="truncate text-xs text-content-muted">{r.username ? `@${r.username}` : r.email}</p>
              </div>
            ) },
            { key: "status", label: "Step", render: (r: any) => (
              <span className="flex flex-wrap gap-1">{STATUS[r.status]}
                {r.proof_status === "pending" && <Badge size="sm" variant="warning">Check views</Badge>}
                {r.help_id && <Badge size="sm" variant="warning">{r.help_way === "call" ? "Call them" : "Write to them"}</Badge>}
                {r.reward_manual && <Badge size="sm" variant="danger">Add Pro by hand</Badge>}
              </span>
            ) },
            { key: "interest", label: "Interest", render: (r: any) => <Badge size="sm" variant={INTEREST[r.interest]?.tone ?? "neutral"}>{INTEREST[r.interest]?.label ?? r.interest}</Badge> },
            { key: "reach", label: "Can we reach their phone?", render: (r: any) => REACH[r.reach] ? <Badge size="sm" variant={REACH[r.reach].tone}>{REACH[r.reach].label}</Badge> : "—" },
            { key: "last_active_at", label: "Last used Influnet", render: (r: any) => (r.last_active_at ? ago(r.last_active_at) : "—") },
            { key: "followers", label: "Followers", align: "right", render: (r: any) => nf.format(r.followers) },
            { key: "views", label: "Views", align: "right", render: (r: any) => `${nf.format(r.views)} / ${nf.format(r.goal_views)}` },
            { key: "opens", label: "Looks", align: "right", render: (r: any) => nf.format(r.opens) },
            { key: "questions", label: "Questions", align: "right", render: (r: any) => nf.format(r.questions) },
            { key: "last_at", label: "Last tap on the collab", align: "right", render: (r: any) => (r.last_at ? ago(r.last_at) : "—") },
          ]} />
      </SectionCard>

      <div className="grid gap-4 lg:grid-cols-2">
        <SectionCard eyebrow="Test accounts left out" title="How far they get">
          <FunnelBars steps={[["Asked", f.offered], ["Opened it", f.opened], ["Said yes", f.accepted], ["Picked an idea", f.planned], ["Posted", f.posted], ["Reached the goal", f.won]].map(([label, value]) => ({ key: String(label), label: String(label), value: Number(value ?? 0) }))} />
        </SectionCard>
        <SectionCard eyebrow="Test accounts left out" title="What they ask and why they wait">
          <Counts title="Questions asked most" rows={data?.questions} label={(k) => collabQuestion(k)?.q ?? k} />
          <Counts title="Why they put it off" rows={data?.reasons} label={reasonLabel} />
        </SectionCard>
      </div>

      <SectionCard eyebrow="Last 30 days" title="Which reminders bring people back" bodyClassName="px-0 sm:px-0">
        <DataTable loading={loading} rows={data?.sends ?? []} columns={[
          { key: "reason", label: "Reminder", render: (r: any) => SENT[r.reason] ?? r.reason },
          { key: "sent", label: "Sent", align: "right", render: (r: any) => nf.format(r.sent) },
          { key: "opened", label: "Tapped", align: "right", render: (r: any) => `${nf.format(r.opened)} (${Math.round((r.opened / Math.max(1, r.sent)) * 100)}%)` },
          { key: "returned", label: "Came back in 2 hours", align: "right", render: (r: any) => `${nf.format(r.returned)} (${Math.round((r.returned / Math.max(1, r.sent)) * 100)}%)` },
        ]} />
      </SectionCard>
    </AdminPage>
  );
}

/** The timer runs every 10 minutes, so half an hour of silence means it is stuck. */
const stopped = (lastRun: string | null) => !lastRun || Date.now() - Date.parse(lastRun) > 30 * 60_000;

type Send = (method: "PATCH" | "POST", body: Record<string, unknown>, done: string) => Promise<boolean>;

function Switches({ data, isSuper, send }: { data: any; isSuper: boolean; send: Send }) {
  const { settings: s, nudges: n } = data;
  const [followers, setFollowers] = useState(String(s.min_followers));
  const [delay, setDelay] = useState(String(s.delay_minutes));
  const on = s.mode !== "off" || n.mode !== "off";
  const late = on && stopped(n.last_run_at);
  const change = (key: "collab_mode" | "nudge_mode", mode: Mode) => {
    if (mode === "everyone" && !window.confirm(key === "collab_mode"
      ? "Offer the collab to every creator who qualifies? They get a notification."
      : "Send a daily reminder to everyone? Real phones will get notifications.")) return;
    void send("PATCH", { [key]: mode }, "Saved.");
  };
  return (
    <SectionCard eyebrow="The switches" title={on ? "Running" : "Everything is off"}>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Labeled label="First collab goes to"><Select value={s.mode} options={MODES} disabled={!isSuper} onChange={(v) => change("collab_mode", v as Mode)} /></Labeled>
        <Labeled label="Daily reminders go to"><Select value={n.mode} options={MODES} disabled={!isSuper} onChange={(v) => change("nudge_mode", v as Mode)} /></Labeled>
        <Labeled label="Followers needed"><Input inputMode="numeric" value={followers} disabled={!isSuper} onChange={(e) => setFollowers(e.target.value.replace(/\D/g, ""))} /></Labeled>
        <Labeled label="Minutes to wait"><Input inputMode="numeric" value={delay} disabled={!isSuper} onChange={(e) => setDelay(e.target.value.replace(/\D/g, ""))} /></Labeled>
      </div>
      {isSuper && (followers !== String(s.min_followers) || delay !== String(s.delay_minutes)) && followers && delay && (
        <Button className="mt-3" variant="brand" size="lg" onClick={() => void send("PATCH", { min_followers: Number(followers), delay_minutes: Number(delay) }, "Saved.")}>Save rules</Button>
      )}
      <p className={`mt-3 text-sm ${late ? "font-semibold text-danger" : "text-content-soft"}`}>
        {!on ? "The timer starts when either one is turned on."
          : n.last_run_at ? `The timer last ran ${ago(n.last_run_at)}.${late ? " It should run every 10 minutes, so something is wrong." : ""}`
          : "The timer has not run yet. It runs every 10 minutes."}
        {!isSuper && " Only a super admin can change these."}
      </p>
    </SectionCard>
  );
}

function StartForm({ send }: { send: Send }) {
  const [found, setFound] = useState<any[] | null>(null);
  const [q, setQ] = useState("");
  const search = async () => {
    const res = await apiFetch<any>(`/api/admin/insights/first_collab_people?search=${encodeURIComponent(q.trim())}`);
    setFound(res.ok ? (res.data?.data?.rows ?? []) : []);
  };
  return (
    <SectionCard eyebrow="By hand" title="Start it for one creator">
      <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); if (q.trim()) void search(); }}>
        <Input className="min-w-60 flex-1" placeholder="Username, name or email" aria-label="Find a creator" value={q} onChange={(e) => setQ(e.target.value)} />
        <Button type="submit" variant="surface" size="lg" disabled={!q.trim()}>Find</Button>
      </form>
      {found && (found.length === 0 ? <p className="mt-3 text-sm text-content-muted">No creator found.</p> : (
        <ul className="mt-3 divide-y divide-hairline">
          {found.map((p) => (
            <li key={p.user_id} className="flex flex-wrap items-center gap-2 py-2">
              <span className="min-w-0 flex-1 text-sm"><b className="text-content">{p.name || "—"}</b> <span className="text-content-muted">{p.username ? `@${p.username}` : p.email}</span></span>
              {p.is_test && <Badge size="sm" variant="neutral">Test</Badge>}
              {REACH[p.reach] && <Badge size="sm" variant={REACH[p.reach].tone}>{p.reach === "on" ? "Phone can be reached" : `Phone: ${REACH[p.reach].label}`}</Badge>}
              <Button variant="surface" size="sm" disabled={p.has_collab} onClick={() => void send("POST", { action: "start", user_id: p.user_id }, "Sent. They have the request now.").then((ok) => ok && void search())}>{p.has_collab ? "Has the collab" : "Send the collab"}</Button>
              {p.has_collab && <Button variant="brand" size="sm" onClick={() => void send("POST", { action: "nudge", about: "collab", user_id: p.user_id }, "Sent.")}>Remind about the collab</Button>}
              <Button variant="surface" size="sm" onClick={() => void send("POST", { action: "nudge", user_id: p.user_id }, "Sent.")}>Send today&apos;s reminder</Button>
            </li>
          ))}
        </ul>
      ))}
    </SectionCard>
  );
}

function Counts({ title, rows, label }: { title: string; rows?: { key: string; n: number }[]; label: (k: string) => string }) {
  return (
    <div className="mb-4 last:mb-0">
      <p className="mb-1 text-xs font-semibold text-content-muted">{title}</p>
      {rows?.length ? <ul>{rows.map((r) => <li key={r.key} className="flex justify-between gap-4 py-1 text-sm text-content"><span>{label(r.key)}</span><b className="tabular-nums">{nf.format(r.n)}</b></li>)}</ul>
        : <p className="text-sm text-content-muted">Nothing yet.</p>}
    </div>
  );
}

const EVENT: Record<string, (d: string | null) => string> = {
  open: (d) => `Opened ${d === "chat" ? "the chat" : d === "help" ? "Talk to our team" : "the collab"}`,
  question: (d) => `Asked: ${collabQuestion(d ?? "")?.q ?? d}`,
  later: (d) => `Put it off: ${reasonLabel(d)}`,
  accept: () => "Said yes", plan: (d) => `Planned the reel (${d})`, link: () => "Sent the reel link", check: (d) => `Reel read: ${d}`,
  views: (d) => `Sent views: ${nf.format(Number(d) || 0)}`, retry: () => "Started a second try", help: (d) => `Asked our team to ${d === "call" ? "call" : "write"}`,
  result: (d) => `Checked: ${d}`, sent: (d) => `We sent: ${d ?? "a reminder"}`,
};

function Person({ row: r, canManage, send, onClose }: { row: any; canManage: boolean; send: Send; onClose: () => void }) {
  const [history, setHistory] = useState<any[] | null>(null);
  const [views, setViews] = useState(String(r.proof_views ?? ""));
  const [note, setNote] = useState("");
  const load = useCallback(async () => {
    const res = await apiFetch<any>(`/api/admin/first-collab?user_id=${r.user_id}`);
    if (res.ok) setHistory(res.data?.rows ?? []);
  }, [r.user_id]);
  useEffect(() => { void load(); }, [load]);
  const act = async (body: Record<string, unknown>, done: string) => { if (await send("POST", { ...body, user_id: r.user_id }, done)) await load(); };
  const link = "text-sm font-semibold text-brand underline-offset-4 hover:underline";

  return (
    <SectionCard eyebrow={r.username ? `@${r.username}` : "Creator"} title={r.name || "Creator"}
      action={<div className="flex flex-wrap gap-2">
        <Link href={`/dashboard/admin/users/${r.user_id}`} className="inline-flex h-8 items-center rounded-lg px-3 text-sm font-semibold text-content-soft underline-offset-4 hover:underline">Open account</Link>
        {canManage && r.status !== "won" && r.status !== "missed" && <Button variant="brand" size="sm" onClick={() => void act({ action: "nudge", about: "collab" }, "Sent.")}>Remind about the collab</Button>}
        {canManage && <Button variant="surface" size="sm" onClick={() => void act({ action: "nudge" }, "Sent.")}>Send today&apos;s reminder</Button>}
        {canManage && r.is_test && <Button variant="surface" size="sm" onClick={() => { if (window.confirm("Start this test account again from nothing?")) void act({ action: "reset" }, "Reset.").then(onClose); }}>Start again</Button>}
        <Button variant="surface" size="sm" onClick={onClose}>Close</Button>
      </div>}>
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-4 text-sm text-content">
          <p>{STATUS[r.status]}. Goal {nf.format(r.goal_views)} views, counted {nf.format(r.views)}.{r.idea ? ` Idea: ${reelIdea(r.idea)?.title}, on ${dateOnly(r.post_on)}.` : ""}{r.count_until ? ` Counting until ${dateOnly(r.count_until)}.` : ""}</p>
          {REACH[r.reach] && <p className="flex flex-wrap items-center gap-2"><b>Can we reach their phone?</b> <Badge size="sm" variant={REACH[r.reach].tone}>{REACH[r.reach].label}</Badge> <span className="text-content-soft">{REACH[r.reach].why}{r.reach !== "on" ? " Call or message them instead." : ""}</span></p>}
          {r.last_reason && <p className="text-content-soft">Last reason for waiting: {reasonLabel(r.last_reason)}</p>}
          {r.reel_url && <p><a className={link} href={r.reel_url} target="_blank" rel="noopener noreferrer">Open the reel</a></p>}
          {r.reel_checks && <ul>{(r.reel_checks as ReelCheck[]).map((k) => <li key={k.key}>{k.ok === null ? `Please check: ${REEL_CHECK_TEXT[k.key].name}` : k.ok ? REEL_CHECK_TEXT[k.key].good : REEL_CHECK_TEXT[k.key].bad}</li>)}</ul>}
          {r.help_id && (
            <div className="rounded-lg border border-hairline p-3">
              <p className="font-semibold">{r.help_way === "call" ? `Wants a call${r.help_phone ? ` on ${r.help_phone}` : ""}${r.help_time ? `, ${r.help_time}` : ""}` : "Wants a message in the app"}</p>
              <p className="text-content-soft">Asked {ago(r.help_at)}.{r.help_reason ? ` ${reasonLabel(r.help_reason)}.` : ""}{r.help_note ? ` “${r.help_note}”` : ""}</p>
              <div className="mt-2 flex flex-wrap items-center gap-3">
                {r.ticket_id && <Link className={link} href="/dashboard/admin/support">Answer in Support</Link>}
                {canManage && <Button variant="brand" size="sm" onClick={() => void act({ action: "help_done" }, "Marked as done.")}>We reached them</Button>}
              </div>
            </div>
          )}
          {r.reward_manual && canManage && <Button variant="brand" size="lg" onClick={() => void act({ action: "reward_done" }, "Marked as done.")}>I added their free Pro</Button>}
          {r.proof_status === "pending" && (
            <div className="space-y-2 rounded-lg border border-hairline p-3">
              <p className="font-semibold">They say {nf.format(r.proof_views ?? 0)} views</p>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <a href={r.proof_url} target="_blank" rel="noopener noreferrer"><img src={r.proof_url} alt="Screenshot of their reel insights" className="max-h-72 rounded-lg border border-hairline" /></a>
              {canManage && <>
                <Labeled label="Views on the screenshot"><Input inputMode="numeric" value={views} onChange={(e) => setViews(e.target.value.replace(/\D/g, ""))} /></Labeled>
                <Button variant="brand" size="lg" disabled={!views} onClick={() => void act({ action: "review", ok: true, views: Number(views) }, "Saved. They have been told.")}>{Number(views) >= r.goal_views ? "Confirm, and give free Pro" : "Confirm these views"}</Button>
                <Labeled label="Or say what is wrong with it"><Input maxLength={300} value={note} placeholder="The number is cut off" onChange={(e) => setNote(e.target.value)} /></Labeled>
                <Button variant="surface" size="lg" disabled={!note.trim()} onClick={() => void act({ action: "review", ok: false, note: note.trim() }, "Sent back to them.")}>Ask for another screenshot</Button>
              </>}
            </div>
          )}
        </div>
        <div>
          <p className="mb-1 text-xs font-semibold text-content-muted">Everything they did and were sent</p>
          {!history ? <p className="text-sm text-content-muted">Loading…</p> : history.length === 0 ? <p className="text-sm text-content-muted">Nothing yet.</p> : (
            <ul className="max-h-96 divide-y divide-hairline overflow-y-auto">
              {history.map((h, i) => (
                <li key={i} className="flex justify-between gap-4 py-2 text-sm">
                  <span className="text-content">{(EVENT[h.kind] ?? ((d) => `${h.kind} ${d ?? ""}`))(h.detail)}{h.kind === "sent" && <span className="text-content-muted">{h.opened_at ? " (tapped)" : h.returned_at ? " (came back)" : ""}</span>}{h.push && <span className="block text-xs text-content-soft">{h.push}</span>}</span>
                  <span className="shrink-0 text-xs text-content-muted">{dateTime(h.at)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </SectionCard>
  );
}
