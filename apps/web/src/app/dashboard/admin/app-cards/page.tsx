"use client";

/**
 * App cards & signup (migration 245): the cards that come up when the app opens,
 * who gets them and how often, what each one achieves, and how many creators
 * finish the short signup and then verify.
 */
import { useEffect, useState } from "react";
import Link from "next/link";
import { Layers } from "lucide-react";
import { SETUP, SETUP_KEYS } from "@influnet/core";
import { apiFetch } from "@/lib/api-client";
import { useAdminAccess } from "@/lib/hooks/use-admin-tier";
import { AdminPage, Badge, Button, DataTable, DateRangeBar, FunnelBars, Input, SectionCard, StatRows, defaultRange, nf, useInsight } from "@/components/dashboard/admin/kit";
import { Labeled, Select, toCount } from "@/components/dashboard/admin/form";

const MODES = { off: "Off", test: "Test accounts only", everyone: "Everyone" };
const AUDIENCE = { all: "Everyone", creators: "Creators", brands: "Brands" };
const NEED: Record<string, string> = {
  verify: "Instagram is verified", ...Object.fromEntries(SETUP_KEYS.map((k) => [k, `${SETUP[k].short} is filled in`])),
  portfolio: "They added a work", campaigns: "No campaign is left to apply to", first_campaign: "They posted a campaign", first_request: "They sent a request or an invite",
  niche_design: "They have the design for their topic", business_proof: "They sent what shows their business is real",
  new_designs: "New: they opened page designs", new_links: "New: they opened or added links",
  new_outside: "New: they opened or added an outside project", new_search: "New: they opened the search",
};
/** Where a card can go, by what the app calls it. */
const LINKS: Record<string, string> = {
  "/dashboard/verification": "Verify Instagram",
  ...Object.fromEntries(SETUP_KEYS.map((k) => [`/dashboard/settings?setup=${k}`, `Fill in: ${SETUP[k].short.toLowerCase()}`])),
  "/dashboard/settings?add=work": "Add a work", "/dashboard/campaigns": "Campaigns", "/dashboard/campaigns/new": "Post a campaign",
  "/dashboard/find-creator": "Find a creator", "/dashboard/requests": "Requests", "/dashboard/projects": "Projects", "/dashboard/messages": "Messages", "/dashboard/profile": "Their profile",
  "/dashboard/profile-viewers": "Who viewed them", "/dashboard/billing": "Influnet Pro", "/dashboard/first-collab": "First collab", "/dashboard/home": "Home",
  "/dashboard/profile/designs": "Page designs", "/dashboard/links": "Their links", "/dashboard/projects/outside": "Add an outside project", "/dashboard/ask": "Search",
};
const ART = {
  badge: "Verified badge", coin: "Coin", camera: "Camera", travel: "Travel", chat: "Chat", megaphone: "Megaphone", trophy: "Trophy", rocket: "Rocket",
  gift: "Gift", calendar: "Calendar", search: "Search", plane: "Paper plane", briefcase: "Briefcase", bag: "Bag", palette: "Paint palette", earth: "Globe",
};
const BLANK = {
  title: "", body: "", button: "Take a look", link: "/dashboard/campaigns", art: "megaphone", audience: "all", need: null as string | null,
  priority: 50, every_hours: 48, max_shows: null as number | null, starts_on: null as string | null, ends_on: null as string | null, active: true,
};
type Card = typeof BLANK & { id?: string };
type Send = (method: "POST" | "PATCH" | "DELETE", body: unknown, done: string, query?: string) => Promise<boolean>;
const share = (n: number, of: number) => (of ? `${nf.format(n)} (${Math.round((n / of) * 100)}%)` : nf.format(n));

export default function AppCardsPage() {
  const { access } = useAdminAccess();
  const isSuper = access?.tier === "super";
  const canManage = isSuper || access?.permissions?.broadcasts === "manage";
  const [range, setRange] = useState(defaultRange(30));
  const [editing, setEditing] = useState<Card | null>(null);
  const [msg, setMsg] = useState("");
  const { data, loading, error, reload } = useInsight<any>("app_cards", range);
  const s = data?.signup ?? {};

  const send: Send = async (method, body, done, query = "") => {
    const res = await apiFetch(`/api/admin/app-cards${query}`, { method, ...(body ? { body: JSON.stringify(body) } : {}) });
    setMsg(res.ok ? done : res.error || "That did not work.");
    if (res.ok) reload();
    return res.ok;
  };

  return (
    <AdminPage eyebrow="Engagement" title="App cards & signup" subtitle="Cards that come up when the app opens, and the short signup" icon={<Layers />} error={error}
      actions={<DateRangeBar range={range} onChange={setRange} onRefresh={reload} />}>
      {msg && <p role="status" className="rounded-lg border border-hairline bg-surface-card px-4 py-3 text-sm font-semibold text-content">{msg}</p>}
      <InzuSwitch isSuper={isSuper} send={send} />
      {data?.settings && <Rules key={data.settings.updated_at} settings={data.settings} shortSignup={data.short_signup} isSuper={isSuper} send={send} />}

      <div className="grid gap-4 lg:grid-cols-2">
        <SectionCard eyebrow="Creators who joined in these dates" title="From signup to verified">
          <FunnelBars steps={[
            { key: "phone", label: "Confirmed their phone", value: (s.left ?? 0) + (s.accounts ?? 0) },
            { key: "account", label: "Made an account", value: s.accounts ?? 0 },
            { key: "verified", label: "Verified Instagram", value: s.verified ?? 0 },
          ]} />
          <p className="mt-3 text-xs text-content-muted">People who confirm their phone and leave are kept for 60 days, so older dates show fewer of them. Test accounts are left out.</p>
        </SectionCard>
        <SectionCard eyebrow={`${nf.format(s.short_accounts ?? 0)} creators`} title="After the short signup">
          <StatRows formatter={(v) => share(v, s.short_accounts ?? 0)} rows={[
            { label: "Verified Instagram", value: s.short_verified ?? 0 },
            ...SETUP_KEYS.map((k) => ({ label: `${SETUP[k].short} filled in`, value: s.items?.[k] ?? 0 })),
          ]} />
        </SectionCard>
      </div>

      {data?.flagged && (
        <SectionCard eyebrow="Today, whatever dates are chosen" title={`Flagged: ${nf.format(data.flagged.total)} not verified in time`} bodyClassName="px-0 sm:px-0">
          <DataTable rows={data.flagged.rows} columns={[
            { key: "username", label: "Creator", render: (r: any) => <span className="font-semibold text-content">{r.username ?? "No username"}</span> },
            { key: "instagram_handle", label: "Instagram they typed", render: (r: any) => (r.instagram_handle ? `@${r.instagram_handle.replace(/^@/, "")}` : "None") },
            { key: "due_on", label: "Had until", align: "right", render: (r: any) => r.due_on },
          ]} />
        </SectionCard>
      )}

      {editing && <Editor key={editing.id ?? "new"} card={editing} send={send} onClose={() => setEditing(null)} />}

      <SectionCard eyebrow="Shown in this order" title="Cards" bodyClassName="px-0 sm:px-0"
        action={canManage ? <Button variant="brand" size="sm" onClick={() => setEditing({ ...BLANK })}>New card</Button> : undefined}>
        <DataTable loading={loading} rows={data?.cards ?? []} onRowClick={canManage ? (r: any) => setEditing(r) : undefined} columns={[
          { key: "title", label: "Card", render: (r: any) => (
            <div className="min-w-0"><p className="flex items-center gap-1.5 font-semibold text-content">{r.title}{!r.active && <Badge size="sm" variant="neutral">Off</Badge>}</p>
              <p className="truncate text-xs text-content-muted">{r.need ? `Stops when: ${NEED[r.need] ?? r.need}` : r.ends_on ? `Until ${r.ends_on}` : "Until you turn it off"}</p></div>
          ) },
          { key: "audience", label: "Who", render: (r: any) => AUDIENCE[r.audience as keyof typeof AUDIENCE] },
          { key: "priority", label: "Order", align: "right", render: (r: any) => r.priority },
          { key: "shown", label: "Shown", align: "right", render: (r: any) => nf.format(r.shown) },
          { key: "people", label: "People", align: "right", render: (r: any) => nf.format(r.people) },
          { key: "tapped", label: "Tapped", align: "right", render: (r: any) => share(r.tapped, r.shown) },
          { key: "done", label: "Did it", align: "right", render: (r: any) => (r.done === null ? "—" : share(r.done, r.people)) },
        ]} />
      </SectionCard>
      <p className="text-sm text-content-soft">Daily phone reminders are switched on in <Link className="font-semibold text-brand underline-offset-4 hover:underline" href="/dashboard/admin/first-collab">First collab &amp; nudges</Link>. One-off messages are in <Link className="font-semibold text-brand underline-offset-4 hover:underline" href="/dashboard/admin/broadcasts">Broadcasts</Link>, and a broadcast always goes before a card.</p>
    </AdminPage>
  );
}

/** Inzu, the mascot in the app: on or off for everyone. */
function InzuSwitch({ isSuper, send }: { isSuper: boolean; send: Send }) {
  const [on, setOn] = useState<boolean | null>(null);
  useEffect(() => {
    fetch(`/api/auth/config?at=${Date.now()}`, { cache: "no-store" }).then((r) => r.json()).then((c) => setOn(c.inzu !== false)).catch(() => {});
  }, []);
  const change = async (v: string) => {
    if (!v || !window.confirm(v === "on" ? "Show Inzu to everyone in the app?" : "Hide Inzu from everyone in the app?")) return;
    if (await send("PATCH", { settings: { inzu: v === "on" } }, "Saved. Phones follow within two minutes, the next time the app is opened.")) setOn(v === "on");
  };
  return (
    <SectionCard eyebrow="The mascot" title={on === null ? "Inzu" : `Inzu: ${on ? "On" : "Off"}`}>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Labeled label="Inzu in the app"><Select value={on === null ? "" : on ? "on" : "off"} options={{ on: "On", off: "Off" }} {...(on === null ? { all: "Checking" } : {})} disabled={!isSuper || on === null} onChange={(v) => void change(v)} /></Labeled>
      </div>
      <p className="mt-3 text-sm text-content-soft">Off removes him from login, sign-up and Home. Everything else stays the same.{!isSuper && " Only a super admin can change this."}</p>
    </SectionCard>
  );
}

function Rules({ settings: s, shortSignup, isSuper, send }: { settings: any; shortSignup: boolean | null; isSuper: boolean; send: Send }) {
  const fields = { gap_minutes: "Minutes between two cards", daily_max: "Most in a day", setup_gap_minutes: "New creators: minutes between", setup_daily_max: "New creators: most in a day", verify_days: "Days to verify Instagram before an account is flagged" };
  const [form, setForm] = useState<Record<string, string>>(Object.fromEntries(Object.keys(fields).map((k) => [k, s[k] == null ? "" : String(s[k])])));
  const changed = Object.keys(fields).filter((k) => s[k] != null && form[k] !== String(s[k]) && form[k] !== "");
  const setMode = (mode: string) => {
    if (!mode || (mode === "everyone" && !window.confirm("Show these cards to everyone who opens the app?"))) return;
    void send("PATCH", { settings: { mode } }, "Saved.");
  };
  const setShort = (v: string) => {
    if (!v || (v === "on" && !window.confirm("New creators get an account before verifying Instagram, and stay locked until they verify. Turn it on?"))) return;
    void send("PATCH", { settings: { short_signup: v === "on" } }, "Saved. The app follows within two minutes.");
  };
  return (
    <SectionCard eyebrow="The rules" title={s.mode ? `Cards: ${MODES[s.mode as keyof typeof MODES]}` : "Cards: not chosen here yet"}>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Labeled label="Cards go to"><Select value={s.mode ?? ""} options={MODES} {...(s.mode ? {} : { all: "Server default" })} disabled={!isSuper} onChange={setMode} /></Labeled>
        <Labeled label="Short creator signup"><Select value={shortSignup === null || shortSignup === undefined ? "" : shortSignup ? "on" : "off"} options={{ on: "On", off: "Off" }} {...(typeof shortSignup === "boolean" ? {} : { all: "Server default" })} disabled={!isSuper} onChange={setShort} /></Labeled>
        {Object.entries(fields).map(([k, label]) => (
          <Labeled key={k} label={label}><Input inputMode="numeric" value={form[k]} disabled={!isSuper} onChange={(e) => setForm({ ...form, [k]: e.target.value.replace(/\D/g, "") })} /></Labeled>
        ))}
      </div>
      {isSuper && changed.length > 0 && <Button className="mt-3" variant="brand" size="lg" onClick={() => void send("PATCH", { settings: Object.fromEntries(changed.map((k) => [k, Number(form[k])])) }, "Saved.")}>Save rules</Button>}
      <p className="mt-3 text-sm text-content-soft">
        “New creators” are those from the short signup who are not verified or not finished. A server default means on for the test server and off for the live one.{!isSuper && " Only a super admin can change these."}
      </p>
    </SectionCard>
  );
}

function Editor({ card, send, onClose }: { card: Card; send: Send; onClose: () => void }) {
  const [c, setC] = useState<Card>(card);
  const [shows, setShows] = useState(card.max_shows ? String(card.max_shows) : "");
  const [saving, setSaving] = useState(false);
  const set = (part: Partial<Card>) => setC((x) => ({ ...x, ...part }));
  const num = (v: string) => Number(v.replace(/\D/g, "") || 0);
  const save = async () => {
    setSaving(true);
    const body = Object.fromEntries(Object.keys(BLANK).map((k) => [k, k === "max_shows" ? (toCount(shows) ?? null) : (c as any)[k]]));
    const ok = await send(c.id ? "PATCH" : "POST", c.id ? { id: c.id, card: body } : { card: body }, "Saved. It shows from the next time the app is opened.");
    setSaving(false);
    if (ok) onClose();
  };
  const links = LINKS[c.link] ? LINKS : { ...LINKS, [c.link]: c.link };
  return (
    <SectionCard eyebrow={c.id ? "Change a card" : "New card"} title={c.title || "Untitled"}
      action={<div className="flex gap-2">
        {c.id && <Button variant="surface" size="sm" onClick={() => { if (window.confirm(`Delete “${card.title}” and its numbers? Turning it off keeps them.`)) void send("DELETE", null, "Deleted.", `?id=${c.id}`).then((ok) => ok && onClose()); }}>Delete</Button>}
        <Button variant="surface" size="sm" onClick={onClose}>Close</Button>
      </div>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Labeled label="Title"><Input maxLength={60} value={c.title} onChange={(e) => set({ title: e.target.value })} /></Labeled>
        <Labeled label="Button"><Input maxLength={24} value={c.button} onChange={(e) => set({ button: e.target.value })} /></Labeled>
        <Labeled label="Text" className="sm:col-span-2"><Input maxLength={160} value={c.body} onChange={(e) => set({ body: e.target.value })} /></Labeled>
        <Labeled label="Opens"><Select value={c.link} options={links} onChange={(link) => set({ link })} /></Labeled>
        <Labeled label="Picture"><Select value={c.art} options={ART} onChange={(art) => set({ art })} /></Labeled>
        <Labeled label="Who sees it"><Select value={c.audience} options={AUDIENCE} onChange={(audience) => set({ audience })} /></Labeled>
        <Labeled label="Stop showing when"><Select all="Never, until I turn it off" value={c.need ?? ""} options={NEED} onChange={(v) => set({ need: v || null })} /></Labeled>
        <Labeled label="Order (100 goes first)"><Input inputMode="numeric" value={String(c.priority || "")} onChange={(e) => set({ priority: num(e.target.value) })} /></Labeled>
        <Labeled label="Hours before the same person sees it again"><Input inputMode="numeric" value={String(c.every_hours || "")} onChange={(e) => set({ every_hours: num(e.target.value) })} /></Labeled>
        <Labeled label="First day"><Input type="date" value={c.starts_on ?? ""} onChange={(e) => set({ starts_on: e.target.value || null })} /></Labeled>
        <Labeled label="Last day"><Input type="date" value={c.ends_on ?? ""} onChange={(e) => set({ ends_on: e.target.value || null })} /></Labeled>
        <Labeled label="Most times per person (empty = no limit)"><Input inputMode="numeric" value={shows} onChange={(e) => setShows(e.target.value.replace(/\D/g, ""))} /></Labeled>
        <Labeled label="Status"><Select value={c.active ? "on" : "off"} options={{ on: "On", off: "Off" }} onChange={(v) => set({ active: v === "on" })} /></Labeled>
      </div>
      <Button className="mt-4" variant="brand" size="lg" disabled={saving || !c.title.trim() || !c.body.trim() || !c.button.trim() || !c.priority || !c.every_hours} onClick={() => void save()}>{saving ? "Saving…" : "Save card"}</Button>
    </SectionCard>
  );
}
