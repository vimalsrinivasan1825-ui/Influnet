"use client";

/**
 * The daily personal reminders (migration 285): what was sent and what came of it, the
 * messages with their switches and words, who would get what today, and who cannot be
 * reached. The Influnet collab itself lives on the First collab page.
 */
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { BellRing } from "lucide-react";
import { compareNudgeGroups, NUDGE_COMPARE_MIN, NUDGE_MESSAGES, nudgeMessage, type NudgeMessage } from "@influnet/core";
import { apiFetch } from "@/lib/api-client";
import { useAdminAccess } from "@/lib/hooks/use-admin-tier";
import { AdminPage, Badge, Button, DataTable, DateRangeBar, ExportButton, Input, KpiRow, SectionCard, ago, buildQuery, dateTime, defaultRange, nf, useInsight } from "@/components/dashboard/admin/kit";
import { Labeled, Select } from "@/components/dashboard/admin/form";
import { REACH } from "@/components/dashboard/admin/collab-person";
import { ReminderEditor } from "@/components/dashboard/admin/reminder-editor";
import { BarChart, CHART_COLORS } from "@/components/ui/chart";
import { SegmentedTabs } from "@/components/ui/tabs";

type Mode = "off" | "test" | "everyone";
type Tab = "results" | "messages" | "plan" | "reach";
type Plan = { user_id: string; name: string | null; creator: boolean; test: boolean; message: string | null; title: string | null; body: string | null; channel: string | null; held: boolean; why: string; when: string };

const MODES: Record<Mode, string> = { off: "Off", test: "Test accounts only", everyone: "Everyone" };
const GROUPS: [NudgeMessage["group"], string][] = [["waiting", "Someone is waiting"], ["work", "New work and interest"], ["steps", "Steps that open Influnet up"], ["habit", "Coming back"], ["collab", "The Influnet collab"]];
const WHO = { creator: "Creators", brand: "Brands", both: "Both" } as const;
const CHANNEL: Record<string, string> = { push: "Phone", email: "Email", whatsapp: "WhatsApp", app: "In the app only" };
/** Messages of the system that came before, still in the history. */
const OLD: Record<string, string> = { verify_later: "Verify your Instagram, after an outage", collab_offer: "The first collab request" };
const nameOf = (key: string) => nudgeMessage(key)?.name ?? OLD[key] ?? "News about the Influnet collab";
const share = (n: number, of: number) => (of ? `${Math.round((n / of) * 100)}%` : "");
/** Who the main switch reaches when it is on for real people. */
const shareOf = (percent: number, chosen: number) =>
  percent >= 100 ? "everyone" : [chosen ? `${chosen} chosen people` : "", percent || !chosen ? `${percent} of every 100 real people` : ""].filter(Boolean).join(" and ");
/** The timer runs every 10 minutes, so half an hour of silence means it is stuck. */
const stuck = (last: string | null) => !last || Date.now() - Date.parse(last) > 30 * 60_000;

export default function RemindersPage() {
  const { access } = useAdminAccess();
  const isSuper = access?.tier === "super";
  const canManage = isSuper || access?.permissions?.reminders === "manage";
  const [range, setRange] = useState(() => defaultRange(30));
  const [tab, setTab] = useState<Tab>("results");
  const [tests, setTests] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [msg, setMsg] = useState("");
  const { data, loading, error, reload } = useInsight<any>("reminders", range, { tests: tests ? 1 : null });
  const s = data?.settings;
  const t = data?.today ?? {};
  const o = data?.others_today ?? {};
  const kind = (key: string): { mode: Mode; words: any } => data?.kinds?.[key] ?? { mode: "off", words: null };

  const patch = async (body: Record<string, unknown>, done: string) => {
    const res = await apiFetch<any>("/api/admin/reminders", { method: "PATCH", body: JSON.stringify(body) });
    if (res.ok) reload();
    return { ok: res.ok, text: res.ok ? done : res.error || "That did not work." };
  };
  const change = async (body: Record<string, unknown>, done: string) => setMsg((await patch(body, done)).text);
  const setMode = (key: "mode" | "email_mode", mode: Mode) => {
    if (mode === "everyone" && !window.confirm(key === "mode" ? `Send reminders to ${shareOf(s?.share_percent, s?.chosen.length)}? Real phones will get notifications, for every message that is on.` : "Email people whose phone cannot be reached? Real people will get emails.")) return;
    void change({ [key]: mode }, "Saved.");
  };
  const setKind = (m: NudgeMessage, mode: Mode) => {
    if (mode === "everyone" && s?.mode === "everyone" && !window.confirm(`Send “${m.name}” to real people from now on?`)) return;
    void change({ key: m.key, mode }, `“${m.name}” is ${mode === "off" ? "off" : mode === "test" ? "on for test accounts" : "on"}.`);
  };

  return (
    <AdminPage eyebrow="Engagement" title="Reminders" subtitle="One useful message at the hour each person opens Influnet, and a second one if they ignore it" icon={<BellRing />} error={error}
      actions={<Button variant="surface" size="lg" onClick={reload}>Refresh</Button>}>
      {msg && (
        <p role="status" className="fixed inset-x-4 bottom-4 z-50 mx-auto flex max-w-xl items-start justify-between gap-4 rounded-lg bg-content px-4 py-3 text-sm font-semibold text-surface-card shadow-lg">
          {msg}<button type="button" className="shrink-0 underline underline-offset-4" onClick={() => setMsg("")}>Close</button>
        </p>
      )}

      {s && <Switches s={s} on={Object.values(data.kinds as Record<string, { mode: Mode }>).filter((k) => k.mode !== "off").length} isSuper={isSuper} canManage={canManage} setMode={setMode} change={change} />}

      <KpiRow loading={loading && !data} columns={4} items={[
        { label: "Sent today", value: nf.format(t.sent ?? 0), tone: "brand", hint: `${nf.format(t.push ?? 0)} to phones, ${nf.format(t.mailed ?? 0)} by email` },
        { label: "Arrived today", value: nf.format(t.delivered ?? 0), tone: "info", hint: t.failed ? `${nf.format(t.failed)} did not arrive` : "Google, Apple or their mail took it" },
        { label: "Came back today", value: nf.format(t.returned ?? 0), tone: "success", hint: `Within 2 hours. ${nf.format(t.opened ?? 0)} tapped it` },
        { label: "Did it", value: nf.format(t.acted ?? 0), tone: "success", hint: "The thing the message was about" },
      ]} />
      <p className="text-sm text-content-soft">
        Also today: {nf.format(o.notices ?? 0)} live notices such as requests and messages, {nf.format(o.broadcast ?? 0)} people got a broadcast, {nf.format(o.by_hand ?? 0)} sent by hand or as collab news. Anyone who got a notice or a broadcast gets no reminder today.
      </p>

      <div className="overflow-x-auto pb-1">
        <SegmentedTabs className="w-max" value={tab} onValueChange={setTab} tabs={[{ value: "results", label: "Results" }, { value: "messages", label: "Messages" }, { value: "plan", label: "Who gets what" }, { value: "reach", label: "Can't be reached" }]} />
      </div>

      {tab === "results" && <Results data={data} loading={loading && !data} range={range} setRange={setRange} tests={tests} setTests={setTests} open={setOpen} />}
      {tab === "messages" && (
        <SectionCard eyebrow={`${NUDGE_MESSAGES.length} messages`} title="What we can say" bodyClassName="px-0 py-0 sm:px-0">
          {GROUPS.map(([group, title]) => (
            <section key={group}>
              <h3 className="border-y border-hairline bg-surface-muted px-5 py-2 text-sm font-semibold text-content sm:px-6">{title}</h3>
              {group === "collab" && <p className="px-5 pt-3 text-sm text-content-soft sm:px-6">Whether creators get the collab at all is set on <Link className="font-semibold text-brand-strong underline underline-offset-4" href="/dashboard/admin/first-collab">First collab & nudges</Link>.</p>}
              <ul className="divide-y divide-hairline">
                {NUDGE_MESSAGES.filter((m) => m.group === group).sort((a, b) => a.tier - b.tier || a.rank - b.rank).map((m) => {
                  const k = kind(m.key);
                  return (
                    <li key={m.key} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3 sm:px-6">
                      <button type="button" onClick={() => setOpen(m.key)} className="min-w-0 flex-1 basis-60 text-left">
                        <span className="flex flex-wrap items-center gap-1.5 text-sm font-semibold text-content hover:underline">{m.name}<Badge size="sm" variant="neutral">{WHO[m.audience]}</Badge>{k.words && <Badge size="sm" variant="info">Your words</Badge>}{m.email && <Badge size="sm" variant="neutral">Email too</Badge>}</span>
                        <span className="block text-sm text-content-soft">{m.who}</span>
                      </button>
                      <Select compact aria-label={`${m.name}: who gets it`} value={k.mode} disabled={!canManage || !data} options={isSuper || k.mode === "everyone" ? MODES : { off: MODES.off, test: MODES.test }} onChange={(v) => setKind(m, v as Mode)} />
                      <Button variant="surface" size="default" onClick={() => setOpen(m.key)}>Open</Button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </SectionCard>
      )}
      {tab === "plan" && s && <WhoGetsWhat chosen={s.chosen} isSuper={isSuper} change={change} />}
      {tab === "reach" && <Answers range={range} setRange={setRange} />}
      {tab === "reach" && <Reach data={data} loading={loading && !data} />}

      {open && nudgeMessage(open) && data && (
        <ReminderEditor key={open} message={nudgeMessage(open)!} words={kind(open).words} tests={data.tests ?? []} canManage={canManage} onClose={() => setOpen(null)}
          save={(words) => patch({ key: open, words }, words ? "Saved. The next one uses your words." : "Back to the built-in words.")}
          test={async (user_id, version) => {
            const res = await apiFetch<any>("/api/admin/reminders", { method: "POST", body: JSON.stringify({ action: "test", user_id, key: open, version }) });
            return { ok: res.ok, text: res.ok ? `“${res.data?.title}”. ${res.data?.push}` : res.error || "That did not work." };
          }} />
      )}
    </AdminPage>
  );
}

function Switches({ s, on, isSuper, canManage, setMode, change }: {
  s: any; on: number; isSuper: boolean; canManage: boolean;
  setMode: (key: "mode" | "email_mode", mode: Mode) => void;
  change: (body: Record<string, unknown>, done: string) => Promise<void>;
}) {
  const [part, setPart] = useState(String(s.share_percent));
  const [held, setHeld] = useState(String(s.holdout_percent));
  const [daily, setDaily] = useState(String(s.email_daily));
  useEffect(() => { setPart(String(s.share_percent)); setHeld(String(s.holdout_percent)); setDaily(String(s.email_daily)); }, [s.share_percent, s.holdout_percent, s.email_daily]);
  const late = s.mode !== "off" && stuck(s.last_run_at);
  const digits = (v: string) => v.replace(/\D/g, "").slice(0, 4);
  const edited = part !== String(s.share_percent) || held !== String(s.holdout_percent) || daily !== String(s.email_daily);
  const save = () => {
    if (s.mode === "everyone" && Number(part) > s.share_percent && !window.confirm(`Send reminders to ${shareOf(Number(part), s.chosen.length)} from now on?`)) return;
    void change({ share_percent: Number(part), holdout_percent: Number(held), email_daily: Number(daily) }, "Saved.");
  };
  return (
    <SectionCard eyebrow="Switches" title={s.mode === "off" ? "Stopped. Nobody gets a reminder." : s.mode === "test" ? "On for test accounts only" : `On for ${shareOf(s.share_percent, s.chosen.length)}`}
      action={canManage && s.mode !== "off" ? <Button variant="destructive" size="lg" onClick={() => void change({ mode: "off" }, "Stopped. Nothing more goes out.")}>Stop everything</Button> : undefined}>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
        <Labeled label="Reminders go to"><Select value={s.mode} options={MODES} disabled={!isSuper} onChange={(v) => setMode("mode", v as Mode)} /></Labeled>
        <Labeled label="Email when no phone"><Select value={s.email_mode} options={MODES} disabled={!isSuper} onChange={(v) => setMode("email_mode", v as Mode)} /></Labeled>
        <Labeled label="In a day, at most"><Select value={String(s.per_day)} options={{ 1: "One", 2: "Two" }} disabled={!isSuper} onChange={(v) => void change({ per_day: Number(v) }, "Saved.")} /></Labeled>
        <Labeled label="Real people who get them, of every 100"><Input inputMode="numeric" value={part} disabled={!isSuper} onChange={(e) => setPart(digits(e.target.value))} /></Labeled>
        <Labeled label="Get nothing, of every 100"><Input inputMode="numeric" value={held} disabled={!isSuper} onChange={(e) => setHeld(digits(e.target.value))} /></Labeled>
        <Labeled label="Reminder emails a day"><Input inputMode="numeric" value={daily} disabled={!isSuper} onChange={(e) => setDaily(digits(e.target.value))} /></Labeled>
      </div>
      {isSuper && edited && part && held && daily && (
        <Button className="mt-3" variant="brand" size="lg" onClick={save}>Save</Button>
      )}
      <p className={`mt-3 text-sm ${late ? "font-semibold text-danger" : "text-content-soft"}`}>
        {s.last_run_at ? `The timer last ran ${dateTime(s.last_run_at)}.` : "The timer has not run yet."}{late ? " It should run every 10 minutes, so something is wrong." : ""} {on} of {NUDGE_MESSAGES.length} messages are on. Nothing goes out from {s.until_hour > 12 ? s.until_hour - 12 : s.until_hour} PM to {s.from_hour} AM in India.
        {!isSuper && " Only a super admin can turn these on. Anyone who manages this page can stop them."}
      </p>
    </SectionCard>
  );
}

function Results({ data, loading, range, setRange, tests, setTests, open }: { data: any; loading: boolean; range: any; setRange: (r: any) => void; tests: boolean; setTests: (v: boolean) => void; open: (key: string) => void }) {
  const p = data?.period ?? {};
  const v = compareNudgeGroups(data?.compare?.sent, data?.compare?.held);
  const days = (data?.daily ?? []).map((d: any) => ({ name: new Date(`${d.day}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }), Returned: d.returned, Rest: d.sent - d.returned }));
  const outcome = (r: any, key: string) => <>{nf.format(r[key])} <span className="text-content-muted">{share(r[key], r.sent)}</span></>;
  const columns = [
    { key: "sent", label: "Sent", align: "right" as const, render: (r: any) => nf.format(r.sent) },
    { key: "delivered", label: "Arrived", align: "right" as const, render: (r: any) => outcome(r, "delivered") },
    { key: "opened", label: "Tapped", align: "right" as const, render: (r: any) => outcome(r, "opened") },
    { key: "returned", label: "Came back in 2 hours", align: "right" as const, render: (r: any) => outcome(r, "returned") },
    { key: "acted", label: "Did it in 3 days", align: "right" as const, render: (r: any) => outcome(r, "acted") },
  ];
  const nothing = <p className="px-5 py-10 text-center text-sm text-content-muted">No reminder was sent in these days.</p>;
  return (
    <>
      <DateRangeBar range={range} onChange={setRange} right={<>
        <label className="flex min-h-9 cursor-pointer items-center gap-2 text-sm text-content-soft"><input type="checkbox" className="size-4 accent-[var(--brand)]" checked={tests} onChange={(e) => setTests(e.target.checked)} />Count test accounts</label>
        <ExportButton path={`/api/admin/insights/reminders?${buildQuery(range)}&format=csv`} filename="reminders.csv" />
      </>} />
      <div className="grid gap-4 lg:grid-cols-3">
        <SectionCard eyebrow={`${nf.format(p.sent ?? 0)} sent to ${nf.format(p.people ?? 0)} people`} title="Every day" className="lg:col-span-2">
          {p.sent ? (
            <>
              <BarChart data={days} height={220} stacked config={{ Returned: { label: "Came back in 2 hours", color: CHART_COLORS[0] }, Rest: { label: "Did not", color: "var(--hairline-strong)" } }}
                bars={[{ dataKey: "Returned", color: CHART_COLORS[0], stackId: "d" }, { dataKey: "Rest", color: "var(--hairline-strong)", stackId: "d" }]} />
              <p className="mt-2 flex flex-wrap gap-4 text-sm text-content-soft"><span className="flex items-center gap-1.5"><i className="size-2.5 rounded-sm" style={{ background: CHART_COLORS[0] }} />Came back in 2 hours</span><span className="flex items-center gap-1.5"><i className="size-2.5 rounded-sm bg-hairline-strong" />Did not</span></p>
            </>
          ) : <p className="py-12 text-center text-sm text-content-muted">No reminder was sent in these days.</p>}
        </SectionCard>
        <SectionCard eyebrow="Compared with people who got nothing" title="Do reminders help?">
          <dl className="grid grid-cols-2 gap-4">
            {([["Got reminders", v.sent, data?.compare?.sent], ["Got nothing", v.held, data?.compare?.held]] as const).map(([label, value, g]) => (
              <div key={label}><dt className="text-sm text-content-soft">{label}</dt><dd className="text-2xl font-semibold tabular-nums text-content">{g ? `${Math.round(value * 100)}%` : "–"}</dd><dd className="text-sm text-content-soft">{nf.format(g?.people ?? 0)} people</dd></div>
            ))}
          </dl>
          <p className="mt-4 text-sm font-semibold text-content">{{
            too_early: "Too early to tell.", helps: `Yes. ${Math.round(v.difference * 100)} more in every 100 came back.`,
            hurts: "They came back less often than people who got nothing.", no_difference: "No clear difference so far.",
          }[v.verdict]}</p>
          <p className="mt-1 text-sm text-content-soft">{v.verdict === "too_early"
            ? data?.settings?.holdout_percent || data?.settings?.share_percent < 100 ? `It needs ${NUDGE_COMPARE_MIN} people on each side.` : "Nobody is held back yet. Set “Get nothing, of every 100” to 10 when you turn reminders on."
            : "How often each person came back within 2 hours of the moment their message went out, or would have."} The Influnet collab and brands waiting for an answer are not counted here: those go to everyone they concern.{data?.settings?.chosen?.length > 0 && " Chosen people are counted too. They may be more active than the rest, so this can look better than it is."}</p>
        </SectionCard>
      </div>

      <SectionCard eyebrow="What the system sent by itself" title="By message" bodyClassName="px-0 sm:px-0">
        <DataTable loading={loading} rows={(data?.messages ?? []).map((r: any) => ({ ...r, id: r.reason }))} empty={nothing} onRowClick={(r: any) => nudgeMessage(r.reason) && open(r.reason)}
          columns={[{ key: "reason", label: "Message", className: "min-w-36", render: (r: any) => <span className="font-semibold text-content">{nameOf(r.reason)}</span> }, ...columns]} />
      </SectionCard>
      <SectionCard eyebrow="New means joined in the 30 days before" title="By kind of person" bodyClassName="px-0 sm:px-0">
        <DataTable loading={loading} rows={(data?.audiences ?? []).map((r: any) => ({ ...r, id: `${r.side}${r.new_person}` }))} empty={nothing}
          columns={[{ key: "side", label: "Who", render: (r: any) => <span className="font-semibold text-content">{r.new_person ? "New " : "Earlier "}{r.side}</span> }, ...columns]} />
      </SectionCard>
      <SectionCard eyebrow="Newest first" title="Last 100 sent" bodyClassName="px-0 sm:px-0">
        <DataTable loading={loading} rows={data?.recent ?? []} empty={nothing} columns={[
          { key: "name", label: "Person", render: (r: any) => <span className="flex items-center gap-1.5 font-semibold text-content">{r.name || "No name"}{r.is_test && <Badge size="sm" variant="neutral">Test</Badge>}</span> },
          { key: "title", label: "Message", className: "min-w-44", render: (r: any) => <><p className="text-content">{r.title || nameOf(r.reason)}</p><p className="text-xs text-content-muted">{nameOf(r.reason)}{r.news ? ", by hand or news" : ""}</p></> },
          { key: "channel", label: "By", render: (r: any) => CHANNEL[r.channel] ?? r.channel },
          { key: "sent_at", label: "When", render: (r: any) => dateTime(r.sent_at) },
          { key: "result", label: "What came of it", render: (r: any) => r.acted ? <Badge size="sm" variant="success">Did it</Badge> : r.returned ? <Badge size="sm" variant="success">Came back</Badge> : r.opened ? <Badge size="sm" variant="info">Tapped</Badge>
            : r.failed ? <span className="text-sm text-danger">{r.why_failed ? r.why_failed.charAt(0).toUpperCase() + r.why_failed.slice(1) : "Did not arrive"}</span> : r.delivered ? <Badge size="sm" variant="neutral">Arrived</Badge> : <span className="text-content-muted">Nothing yet</span> },
        ]} />
      </SectionCard>
      <p className="text-sm text-content-soft">
        Arrived means Google, Apple or their mail service took it. Nobody can tell us whether a notification was read on the lock screen: if a person sees it and does not tap, it counts as not tapped. Coming back within 2 hours is the closest we can measure. Arrived, by email and “did it” are counted from 31 December 2026.
      </p>
    </>
  );
}

function WhoGetsWhat({ chosen, isSuper, change }: { chosen: string[]; isSuper: boolean; change: (body: Record<string, unknown>, done: string) => Promise<void> }) {
  const [as, setAs] = useState<"everyone" | "now">("everyone");
  const [show, setShow] = useState<"some" | "held" | "none">("some");
  const [plan, setPlan] = useState<Plan[] | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    setPlan(null);
    setError("");
    const res = await apiFetch<{ plan: Plan[] }>(`/api/admin/reminders?as=${as}&hour=any`);
    if (res.ok) setPlan(res.data?.plan ?? []);
    else setError(res.error || "Could not work that out.");
  }, [as]);
  useEffect(() => { void load(); }, [load]);
  const choose = async (r: Plan) => {
    const out = chosen.includes(r.user_id);
    await change({ chosen: out ? chosen.filter((id) => id !== r.user_id) : [...chosen, r.user_id] }, out ? `${r.name || "They"} is no longer chosen.` : `${r.name || "They"} is chosen and always gets reminders.`);
    await load();
  };
  const some = (plan ?? []).filter((r) => r.message && !r.held);
  const held = (plan ?? []).filter((r) => r.held);
  const none = (plan ?? []).filter((r) => !r.message);
  const rows = ({ some, held, none })[show].map((r) => ({ ...r, id: r.user_id }));
  return (
    <SectionCard eyebrow="Nothing is sent by looking here" title="Who would get what today" bodyClassName="px-0 sm:px-0"
      action={<div className="flex flex-wrap items-center gap-2"><Select compact aria-label="Judge it" value={as} options={{ everyone: "As if everything was on", now: "With today's switches" }} onChange={(v) => setAs(v as "everyone" | "now")} /><Button variant="surface" size="default" onClick={() => void load()}>Look again</Button></div>}>
      <div className="px-5 pb-3 sm:px-6">
        <SegmentedTabs size="sm" value={show} onValueChange={setShow} tabs={[{ value: "some", label: "Would get one", count: some.length }, { value: "held", label: "Held back, to compare", count: held.length }, { value: "none", label: "Would get nothing", count: none.length }]} />
      </div>
      {error && <p role="alert" className="px-5 pb-3 text-sm font-semibold text-danger sm:px-6">{error}</p>}
      <DataTable loading={!plan && !error} rows={rows} empty={<p className="px-5 py-10 text-center text-sm text-content-muted">Nobody.</p>} columns={[
        { key: "name", label: "Person", render: (r: Plan) => <span className="flex flex-wrap items-center gap-1.5 font-semibold text-content">{r.name || "No name"}<Badge size="sm" variant="neutral">{r.creator ? "Creator" : "Brand"}</Badge>{r.test && <Badge size="sm" variant="info">Test</Badge>}{chosen.includes(r.user_id) && <Badge size="sm" variant="success">Chosen</Badge>}</span> },
        ...(show !== "none" ? [
          { key: "title", label: "Message", className: "min-w-52", render: (r: Plan) => <><p className="font-semibold text-content">{r.title}</p><p className="text-content-soft">{r.body}</p></> },
          { key: "channel", label: "By", render: (r: Plan) => CHANNEL[r.channel ?? ""] },
        ] : []),
        { key: "when", label: "Their hours", className: "min-w-40", render: (r: Plan) => r.when },
        { key: "why", label: "Why", className: "min-w-44", render: (r: Plan) => <span className="text-content-soft">{r.why}</span> },
        ...(isSuper ? [{ key: "choose", label: "", render: (r: Plan) => r.test ? null : <Button variant="surface" size="default" onClick={() => void choose(r)}>{chosen.includes(r.user_id) ? "Stop choosing" : "Choose"}</Button> }] : []),
      ]} />
      <p className="px-5 pt-3 text-sm text-content-soft sm:px-6">Up to 500 people, most recently active first. The hour of the day is ignored here; the timer waits for each person&apos;s own hour. Chosen people always get reminders, whatever the share is.</p>
    </SectionCard>
  );
}

const PLACE: Record<string, string> = { signup: "While signing up", opening: "Opening the app", verified: "Instagram verified", moment: "After a request or project" };
const PHONE: Record<string, string> = { ios: "iPhone", android: "Android", unknown: "Unknown" };

/** Did asking work: who joined and can be reached, and what they said (migration 294). */
function Answers({ range, setRange }: { range: any; setRange: (r: any) => void }) {
  const { data, loading } = useInsight<any>("push_answers", range);
  const none = (text: string) => <p className="px-5 py-10 text-center text-sm text-content-muted">{text}</p>;
  const part = (key: string, label: string) => ({ key, label, align: "right" as const, render: (r: any) => <>{nf.format(r[key])} <span className="text-content-muted">{share(r[key], r.people)}</span></> });
  const people = { key: "people", label: "People", align: "right" as const, render: (r: any) => nf.format(r.people) };
  return (
    <>
      <DateRangeBar range={range} onChange={setRange} />
      <SectionCard eyebrow="By the day they joined, as things are now" title="New people we can reach by phone" bodyClassName="px-0 sm:px-0">
        <DataTable loading={loading && !data} rows={(data?.joined ?? []).map((r: any) => ({ ...r, id: r.day }))} empty={none("Nobody joined in these days.")} columns={[
          { key: "day", label: "Joined", render: (r: any) => new Date(`${r.day}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }) },
          people, part("loud", "Can be reached"), part("quiet", "Quietly, iPhone"),
          { key: "brands", label: "Of them brands", align: "right" as const, render: (r: any) => `${nf.format(r.brands_reached)} of ${nf.format(r.brands)}` },
        ]} />
      </SectionCard>
      <SectionCard eyebrow="Each person's last answer. Kept since 31 December 2026" title="What they said when we asked" bodyClassName="px-0 sm:px-0">
        <DataTable loading={loading && !data} rows={(data?.answers ?? []).map((r: any) => ({ ...r, id: `${r.place}${r.platform}` }))} empty={none("No answers in these days.")} columns={[
          { key: "place", label: "Asked", render: (r: any) => <span className="font-semibold text-content">{PLACE[r.place] ?? r.place}</span> },
          { key: "platform", label: "Phone", render: (r: any) => PHONE[r.platform] ?? r.platform },
          people, part("allowed", "Allowed"), part("refused", "Refused"), part("not_now", "Not now"), part("settings", "Went to Settings"),
        ]} />
      </SectionCard>
    </>
  );
}

function Reach({ data, loading }: { data: any; loading: boolean }) {
  const sides = [["creators", "Creators"], ["brands", "Brands"]] as const;
  return (
    <>
      <div className="grid gap-4 lg:grid-cols-2">
        {sides.map(([key, title]) => {
          const r = data?.reach?.[key];
          return (
            <SectionCard key={key} eyebrow={`${nf.format(r?.total ?? 0)} accounts`} title={title}>
              <ul className="divide-y divide-hairline text-sm">
                {([["By phone", r?.push], ["No phone, but by email", r?.mailable], ["Not at all", r?.nobody], ["Turned reminders off", r?.opted_out]] as const).map(([label, n]) => (
                  <li key={label} className="flex justify-between gap-4 py-2"><span className="text-content">{label}</span><span className="tabular-nums"><b className="text-content">{nf.format(n ?? 0)}</b> <span className="text-content-muted">{share(n ?? 0, r?.total ?? 0)}</span></span></li>
                ))}
              </ul>
              <p className="mt-3 text-sm text-content-soft">Why no phone: {nf.format(r?.never_asked ?? 0)} never registered one, {nf.format(r?.turned_off ?? 0)} turned notifications off, {nf.format(r?.signed_out ?? 0)} logged out, {nf.format(r?.gone ?? 0)} removed the app.</p>
            </SectionCard>
          );
        })}
      </div>
      <SectionCard eyebrow="Most recently active first, up to 100" title="Phones we cannot reach" bodyClassName="px-0 sm:px-0">
        <DataTable loading={loading} rows={(data?.unreachable ?? []).map((r: any) => ({ ...r, id: r.user_id }))} empty={<p className="px-5 py-10 text-center text-sm text-content-muted">Everyone can be reached.</p>} columns={[
          { key: "name", label: "Person", render: (r: any) => <span className="flex items-center gap-1.5 font-semibold text-content">{r.name || "No name"}<Badge size="sm" variant="neutral">{r.side === "creators" ? "Creator" : "Brand"}</Badge></span> },
          { key: "reach", label: "Why", render: (r: any) => (r.opted_out ? "They turned reminders off." : REACH[r.reach]?.why ?? r.reach) },
          { key: "mail", label: "Email", render: (r: any) => (r.email_ok ? "Can be used" : "Not confirmed, or it bounced") },
          { key: "last_active_at", label: "Last used Influnet", render: (r: any) => (r.last_active_at ? ago(r.last_active_at) : "Never") },
        ]} />
      </SectionCard>
      <p className="text-sm text-content-soft">WhatsApp is ready in the system but has no number yet, so nothing goes that way.</p>
    </>
  );
}
