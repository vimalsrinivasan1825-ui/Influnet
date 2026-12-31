"use client";

/**
 * The first collab with Influnet, and the daily reminders. The list comes first:
 * who has to be contacted, by whom, and what came of it. Settings and figures are
 * below it.
 */
import { useEffect, useState } from "react";
import { Rocket } from "lucide-react";
import { collabQuestion } from "@influnet/core";
import { apiFetch } from "@/lib/api-client";
import { useAdminAccess } from "@/lib/hooks/use-admin-tier";
import { Switch } from "@/components/ui/switch";
import { SegmentedTabs } from "@/components/ui/tabs";
import { AdminPage, Badge, Button, DataTable, FunnelBars, Input, KpiRow, SectionCard, ago, dateOnly, nf, useInsight } from "@/components/dashboard/admin/kit";
import { Labeled, SearchBox, Select } from "@/components/dashboard/admin/form";
import { CollabPerson, LastContact, REACH, reasonLabel, speaks, STATUS } from "@/components/dashboard/admin/collab-person";

type Mode = "off" | "test" | "everyone";
const MODES: Record<Mode, string> = { off: "Off", test: "Test accounts only", everyone: "Everyone" };
const INTEREST: Record<string, { label: string; tone: "success" | "warning" | "neutral" | "danger" | "info" }> = {
  started: { label: "Started", tone: "success" },
  interested: { label: "Interested", tone: "info" },
  help: { label: "Wants help", tone: "warning" },
  looked: { label: "Looked once", tone: "neutral" },
  pushed_back: { label: "Keeps putting it off", tone: "danger" },
  unopened: { label: "Not opened", tone: "neutral" },
};
const FILTERS = { ...STATUS, interested: "Interested, not started", pushed_back: "Keeps putting it off", unopened: "Not opened", unreachable: "Phone can't be reached", unassigned: "To contact, nobody on it" };
const TABS = ["needs", "mine", "call_back", "help", "proof"] as const;
const EMPTY: Record<string, string> = {
  needs: "Nobody has to be contacted right now.", mine: "No creators are given to you.", call_back: "No call backs are due.", help: "Nobody asked for our team.", proof: "No screenshots are waiting.",
};
/** One email each, and the daily limit is small (Admin → Emails). */
const MAX_EMAILS = 30;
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
  const [filter, setFilter] = useState("needs");
  const [language, setLanguage] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState<any>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [msg, setMsg] = useState("");
  const { data, loading, error, reload } = useInsight<any>("first_collab", null, { filter, language, search: query, limit: 50, offset: page * 50 });
  // The to-do list opens this page on one queue.
  useEffect(() => {
    const show = new URLSearchParams(window.location.search).get("show");
    if (show && (TABS as readonly string[]).includes(show)) setFilter(show);
  }, []);
  const f = data?.funnel ?? {};
  const w = data?.waiting ?? {};
  const rows: any[] = data?.rows ?? [];
  const team: { id: string; name: string; open: number; done: number }[] = data?.team ?? [];
  const show = (next: { filter?: string; language?: string; query?: string }) => {
    if (next.filter !== undefined) setFilter(next.filter);
    if (next.language !== undefined) setLanguage(next.language);
    if (next.query !== undefined) setQuery(next.query);
    setPage(0);
    setPicked([]);
  };

  const call = async (method: "PATCH" | "POST", body: Record<string, unknown>, done: string) => {
    const res = await apiFetch<any>("/api/admin/first-collab", { method, body: JSON.stringify(body) });
    if (res.ok) reload();
    return { ok: res.ok, text: res.ok ? (res.data?.push ? `“${res.data.outcome}”. ${res.data.push}` : done) : res.error || "That did not work.", data: res.data };
  };
  const send: Send = async (method, body, done) => {
    setMsg(body.action === "start" || body.action === "nudge" ? "Sending, and checking whether their phone got it…" : "");
    const res = await call(method, body, done);
    setMsg(res.text);
    return res.ok;
  };
  const assignPicked = async (to: string) => {
    const name = team.find((m) => m.id === to)?.name;
    if (await send("POST", { action: "assign", user_ids: picked, to: to === "nobody" ? null : to }, name ? `${picked.length} given to ${name}. They are on their to-do list.` : `${picked.length} given to nobody.`)) setPicked([]);
  };
  const emailPicked = async () => {
    if (!window.confirm(`Email ${picked.length} ${picked.length === 1 ? "creator" : "creators"} about their collab? Each gets one email about the step they are on.`)) return;
    setMsg("Sending the emails…");
    const res = await call("POST", { action: "email", user_ids: picked }, "");
    if (!res.ok) return setMsg(res.text);
    const failed: { user_id: string; why: string }[] = res.data?.failed ?? [];
    const why = [...new Set(failed.map((x) => x.why))].map((reason) => `${failed.filter((x) => x.why === reason).length} not sent because ${reason}.`);
    setMsg([`${res.data?.sent ?? 0} ${res.data?.sent === 1 ? "email" : "emails"} sent.`, ...why].join(" "));
    setPicked(failed.map((x) => x.user_id));
  };

  return (
    <AdminPage eyebrow="Engagement" title="First collab & nudges" subtitle="Who to contact about Influnet's own collab, and the daily reminders" icon={<Rocket />} error={error}
      actions={<Button variant="surface" size="lg" onClick={reload}>Refresh</Button>}>
      {msg && (
        <p role="status" className="fixed inset-x-4 bottom-4 z-50 mx-auto flex max-w-xl items-start justify-between gap-4 rounded-lg bg-content px-4 py-3 text-sm font-semibold text-surface-card shadow-lg">
          {msg}<button type="button" className="shrink-0 underline underline-offset-4" onClick={() => setMsg("")}>Close</button>
        </p>
      )}

      <KpiRow loading={loading && !data} columns={4} items={[
        { label: "To contact", value: nf.format(w.needs ?? 0), tone: w.needs ? "warning" : "success", hint: "They asked, a call back is due, or their phone can't be reached" },
        { label: "To contact, nobody on it", value: nf.format(w.unassigned ?? 0), tone: w.unassigned ? "warning" : "success" },
        { label: "Phone can't be reached", value: nf.format(w.unreachable ?? 0), tone: "info", hint: "Call, WhatsApp or email them" },
        { label: "Free Pro to add by hand", value: nf.format(w.reward ?? 0), tone: w.reward ? "warning" : "success", hint: "They already pay by autopay" },
      ]} />

      <SectionCard eyebrow={`${nf.format(data?.total ?? 0)} creators`} title="Creators" bodyClassName="px-0 sm:px-0"
        action={<div className="flex flex-wrap items-center gap-2">
          <SearchBox placeholder="Name, username or email…" onSearch={(q) => show({ query: q, ...(q ? { filter: "" } : {}) })} />
          <Select compact all="Any language" aria-label="Language" value={language} options={Object.fromEntries((data?.languages ?? []).map((l: string) => [l, l]))} onChange={(v) => show({ language: v })} />
          <Select compact all="Any step" aria-label="Step" value={filter in FILTERS ? filter : ""} options={FILTERS} onChange={(v) => show({ filter: v })} />
        </div>}>
        <div className="overflow-x-auto pb-3">
          <SegmentedTabs size="sm" className="w-max" value={(TABS as readonly string[]).includes(filter) ? filter : filter === "" ? "" : "other"} onValueChange={(v) => show({ filter: v })}
            tabs={[
              { value: "needs", label: "To contact", count: w.needs ?? 0 }, { value: "mine", label: "Given to me", count: w.mine ?? 0 }, { value: "call_back", label: "Call back today", count: w.call_back ?? 0 },
              { value: "help", label: "Asked for us", count: w.help ?? 0 }, { value: "proof", label: "Screenshots", count: w.proof ?? 0 }, { value: "", label: "Everyone" },
            ]} />
        </div>
        {canManage && picked.length > 0 && (
          <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl bg-surface-muted px-3 py-2 text-sm">
            <b className="text-content">{picked.length} selected</b>
            <Select compact all="Give to…" aria-label="Give the selected creators to" value="" options={{ ...Object.fromEntries(team.map((m) => [m.id, m.name])), nobody: "Nobody" }} onChange={(v) => v && void assignPicked(v)} />
            <Button variant="surface" size="default" disabled={picked.length > MAX_EMAILS} onClick={() => void emailPicked()}>Email them</Button>
            <Button variant="ghost" size="default" onClick={() => setPicked([])}>Clear</Button>
            {picked.length > MAX_EMAILS && <span className="text-content-soft">Emails go to {MAX_EMAILS} at a time.</span>}
          </div>
        )}
        <DataTable loading={loading && !data} rows={rows} total={data?.total} page={page} onPage={(p) => { setPage(p); setPicked([]); }} onRowClick={(r: any) => setOpen(r)}
          empty={<p className="px-5 py-10 text-center text-sm text-content-muted">{query || language ? "No creator matches." : EMPTY[filter] ?? "No creators here."}</p>}
          columns={[
            ...(canManage ? [{ key: "pick", label: "", className: "w-10", render: (r: any) => (
              // The whole cell takes the tap, so a near miss does not open the creator.
              <label className="-m-3 flex cursor-pointer p-3" onClick={(e) => e.stopPropagation()}>
                <input type="checkbox" className="size-4 accent-[var(--brand)]" aria-label={`Select ${r.name || "creator"}`} checked={picked.includes(r.user_id)}
                  onChange={(e) => setPicked((p) => (e.target.checked ? [...p, r.user_id] : p.filter((x) => x !== r.user_id)))} />
              </label>
            ) }] : []),
            { key: "name", label: "Creator", render: (r: any) => (
              <div className="min-w-0">
                {/* A button, so the keyboard can open them too. */}
                <button type="button" className="flex max-w-full items-center gap-1.5 text-left font-semibold text-content hover:underline"><span className="truncate">{r.name || "—"}</span>{r.is_test && <Badge size="sm" variant="neutral">Test</Badge>}</button>
                <p className="truncate text-xs text-content-muted">{r.username ? `@${r.username}` : r.email}, {nf.format(r.followers)} followers</p>
              </div>
            ) },
            { key: "languages", label: "Speaks", render: (r: any) => speaks(r).length ? speaks(r).join(", ") : <span className="text-content-muted">Not known</span> },
            { key: "status", label: "Step", render: (r: any) => (
              <span className="flex flex-wrap items-center gap-1">{STATUS[r.status]}
                {r.status === "offered" && <Badge size="sm" variant={INTEREST[r.interest]?.tone ?? "neutral"}>{INTEREST[r.interest]?.label ?? r.interest}</Badge>}
                {r.proof_status === "pending" && <Badge size="sm" variant="warning">Check views</Badge>}
                {r.help_id && r.status !== "offered" && <Badge size="sm" variant="warning">Wants help</Badge>}
                {r.reward_manual && <Badge size="sm" variant="danger">Add Pro by hand</Badge>}
              </span>
            ) },
            { key: "reach", label: "Notifications reach them?", render: (r: any) => REACH[r.reach] ? <Badge size="sm" variant={REACH[r.reach].tone}>{REACH[r.reach].label}</Badge> : "—" },
            { key: "contact_at", label: "Last contact", render: (r: any) => <><LastContact row={r} />{r.call_back_on && <p className="text-xs font-semibold text-content-soft">Call back {dateOnly(r.call_back_on)}</p>}</> },
            { key: "assigned_to", label: "Given to", render: (r: any) => r.assigned_name ? <span className={r.done_at ? "text-content-muted" : "text-content"}>{r.assigned_name}{r.done_at ? ", done" : ""}</span> : <span className="text-content-muted">Nobody</span> },
            { key: "last_active_at", label: "Last used Influnet", render: (r: any) => (r.last_active_at ? ago(r.last_active_at) : "—") },
          ]} />
        {canManage && rows.length > 1 && (
          <div className="pt-3"><Button variant="surface" size="sm" onClick={() => setPicked(picked.length === rows.length ? [] : rows.map((r) => r.user_id))}>{picked.length === rows.length ? "Select none" : `Select all ${rows.length} on this page`}</Button></div>
        )}
      </SectionCard>
      {open && <CollabPerson key={open.user_id} first={open} canManage={canManage} act={(body, done) => call("POST", body, done)} onClose={() => setOpen(null)} />}

      <SectionCard eyebrow="Our team" title="Who has whom">
        <ul className="divide-y divide-hairline text-sm">
          {team.map((m) => (
            <li key={m.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
              <span className="font-semibold text-content">{m.name}</span>
              <span className="flex items-center gap-3 text-content-soft">{nf.format(m.open)} to contact, {nf.format(m.done)} done
                {m.open > 0 && <Button variant="surface" size="sm" onClick={() => { show({ filter: m.id }); window.scrollTo({ top: 0, behavior: "smooth" }); }}>Show them</Button>}
              </span>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-sm text-content-soft">Someone missing? Give them “First collab & nudges” at manage in Team & roles. Then they can be picked here, and creators given to them show in their to-do list.</p>
      </SectionCard>

      {canManage && <StartForm send={send} />}
      {data?.settings && <Switches data={data} isSuper={isSuper} send={send} />}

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
        <DataTable loading={loading && !data} rows={data?.sends ?? []} columns={[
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
    <SectionCard eyebrow="Settings" title={on ? "Running" : "Everything is off"}>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Labeled label="First collab goes to"><Select value={s.mode} options={MODES} disabled={!isSuper} onChange={(v) => change("collab_mode", v as Mode)} /></Labeled>
        <Labeled label="Daily reminders go to"><Select value={n.mode} options={MODES} disabled={!isSuper} onChange={(v) => change("nudge_mode", v as Mode)} /></Labeled>
        <Labeled label="Followers needed"><Input inputMode="numeric" value={followers} disabled={!isSuper} onChange={(e) => setFollowers(e.target.value.replace(/\D/g, ""))} /></Labeled>
        <Labeled label="Minutes to wait"><Input inputMode="numeric" value={delay} disabled={!isSuper} onChange={(e) => setDelay(e.target.value.replace(/\D/g, ""))} /></Labeled>
      </div>
      <div className="mt-4 flex items-start gap-3">
        <Switch label="Creators can ask our team to contact them" checked={!!s.help_open} disabled={!isSuper} onCheckedChange={(v) => void send("PATCH", { help_open: v }, v ? "On. Creators see “Have the team contact me”." : "Off. The button is gone, and the chat answers them.")} />
        <div className="text-sm"><p className="font-semibold text-content">Creators can ask our team to contact them</p>
          <p className="text-content-soft">{s.help_open ? "The app shows “Have the team contact me”. Give each request to someone below." : "The app does not show the button. Requests already sent stay in the list."}</p></div>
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
