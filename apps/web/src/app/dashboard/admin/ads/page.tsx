"use client";

/**
 * What was spent on advertising against new accounts: a day-by-day table whose
 * amount is typed in place, and the entries per platform behind it.
 */
import { useState } from "react";
import { BadgeIndianRupee, Pencil, Plus, Trash2 } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { BarChart, CHART_COLORS } from "@/components/ui/chart";
import {
  AdminPage, Button, DataTable, DateRangeBar, ExportButton, Input, KpiRow, SectionCard, StatRows,
  buildQuery, dateOnly, defaultRange, istToday, nf, rupees, shiftDays, useInsight, type Range,
} from "@/components/dashboard/admin/kit";
import { Labeled, Select, toCount, toPaise } from "@/components/dashboard/admin/form";

const PLATFORMS = {
  meta: "Meta", google: "Google", youtube: "YouTube", linkedin: "LinkedIn", x: "X",
  influencer: "Paid creators", offline: "Offline", other: "Other",
};

export default function AdSpendPage() {
  const [range, setRange] = useState(defaultRange(30));
  const [platform, setPlatform] = useState("");
  const [page, setPage] = useState(0);
  const [editing, setEditing] = useState<any | null>(null);
  const [note, setNote] = useState("");
  const params = { platform, limit: 50, offset: page * 50 };
  const { data, loading, error, reload } = useInsight<any>("ad_spend", range, params);
  const daily = useInsight<any>("ad_daily", range);
  const s = data?.summary ?? {};
  // The same people as the daily table: test accounts are left out of both.
  const t = daily.data?.totals ?? {};
  const refresh = () => { reload(); daily.reload(); };

  const remove = async (r: any) => {
    if (!window.confirm(`Delete ${rupees(r.amount_paise)} on ${dateOnly(r.spent_on)}? This cannot be undone.`)) return;
    const res = await apiFetch("/api/admin/ads", { method: "DELETE", body: JSON.stringify({ id: r.id }) });
    setNote(res.ok ? "" : res.error || "Could not delete that.");
    refresh();
  };

  const series = (data?.series ?? []).map((r: any) => ({
    name: new Date(r.day).toLocaleDateString("en-IN", { day: "numeric", month: "short" }), Spend: Math.round(r.spend_paise / 100),
  }));

  return (
    <AdminPage
      eyebrow="Influnet dashboard"
      title="Spent on ads"
      subtitle="Advertising spend per platform, and what each new account cost"
      icon={<BadgeIndianRupee />}
      error={error || daily.error}
      actions={
        <DateRangeBar
          range={range}
          onChange={(r) => { setRange(r); setPage(0); }}
          onRefresh={refresh}
          right={
            <>
              <ExportButton path={`/api/admin/insights/ad_spend?${buildQuery(range, { ...params, limit: 500, offset: 0, format: "csv" })}`} filename={`influnet-ad-spend-${range.from}.csv`} label="Entries CSV" />
              <Button variant="brand" size="lg" onClick={() => setEditing(editing ? null : {})}><Plus /> Add spend</Button>
            </>
          }
        />
      }
    >
      <KpiRow
        loading={(loading && !data) || (daily.loading && !daily.data)}
        columns={5}
        items={[
          { label: "Spent", value: rupees(t.spend_paise), tone: "warning" },
          { label: "New accounts", value: nf.format(t.new_users ?? 0), tone: "success", hint: "From everywhere, not only ads" },
          { label: "Cost per new account", value: t.cpr_paise != null ? rupees(t.cpr_paise) : "—", tone: "info" },
          { label: "Clicks", value: nf.format(s.clicks ?? 0), tone: "neutral" },
          { label: "Cost per ad signup", value: s.cost_per_reported_signup_paise != null ? rupees(s.cost_per_reported_signup_paise) : "—", tone: "neutral", hint: `${nf.format(s.reported_signups ?? 0)} reported by the platforms` },
        ]}
      />
      {editing && <SpendForm key={editing.id ?? "new"} entry={editing} onDone={() => { setEditing(null); refresh(); }} onCancel={() => setEditing(null)} />}
      {note && <p role="alert" className="text-sm font-semibold text-danger">{note}</p>}

      <DailyTable range={range} report={daily} onRange={(r) => { setRange(r); setPage(0); }} onSaved={refresh} onError={setNote} />

      <div className="grid gap-4 lg:grid-cols-3">
        <SectionCard eyebrow="Trend" title="Spend per day" className="lg:col-span-2">
          {!series.some((r: any) => r.Spend > 0) ? (
            <p className="py-12 text-center text-sm text-content-muted">No spend in this range.</p>
          ) : (
            <BarChart data={series} config={{ Spend: { label: "Spent (₹)", color: CHART_COLORS[3] } }} bars={[{ dataKey: "Spend", color: CHART_COLORS[3] }]} height={220} prefix="₹" />
          )}
        </SectionCard>
        <SectionCard eyebrow="Split" title="By platform">
          <StatRows formatter={(v) => rupees(v)} rows={(data?.by_platform ?? []).map((r: any) => ({ label: (PLATFORMS as any)[r.platform] ?? r.platform, value: r.spend_paise ?? r.amount_paise ?? 0 }))} />
        </SectionCard>
      </div>

      <SectionCard
        eyebrow={`${nf.format(data?.total ?? 0)} entries`}
        title="Entries"
        bodyClassName="px-0 sm:px-0"
        action={<Select compact all="Every platform" aria-label="Platform" value={platform} options={PLATFORMS} onChange={(v) => { setPlatform(v); setPage(0); }} />}
      >
        <DataTable
          loading={loading}
          rows={data?.rows ?? []}
          total={data?.total}
          page={page}
          onPage={setPage}
          columns={[
            { key: "spent_on", label: "Day", render: (r: any) => dateOnly(r.spent_on) },
            { key: "platform", label: "Platform", render: (r: any) => (PLATFORMS as any)[r.platform] ?? r.platform },
            { key: "campaign", label: "Campaign", render: (r: any) => (
              <div className="min-w-0">
                <p className="truncate text-sm text-content">{r.campaign || "—"}</p>
                {r.note && <p className="truncate text-xs text-content-muted">{r.note}</p>}
              </div>
            ) },
            { key: "impressions", label: "Views", align: "right", render: (r: any) => (r.impressions == null ? "—" : nf.format(r.impressions)) },
            { key: "clicks", label: "Clicks", align: "right", render: (r: any) => (r.clicks == null ? "—" : nf.format(r.clicks)) },
            { key: "signups", label: "Signups", align: "right", render: (r: any) => (r.signups == null ? "—" : nf.format(r.signups)) },
            { key: "amount_paise", label: "Spent", align: "right", render: (r: any) => rupees(r.amount_paise) },
            { key: "act", label: "", align: "right", render: (r: any) => (
              <div className="flex justify-end gap-1">
                <Button variant="ghost" size="icon-sm" aria-label="Edit" onClick={() => setEditing(r)}><Pencil /></Button>
                <Button variant="ghost" size="icon-sm" aria-label="Delete" onClick={() => void remove(r)}><Trash2 /></Button>
              </div>
            ) },
          ]}
          empty={
            <div className="px-6 py-12 text-center">
              <p className="text-sm font-semibold text-content">No spend here.</p>
              <p className="mt-1 text-sm text-content-muted">Add what each platform charged, once a day or once a week.</p>
            </div>
          }
        />
      </SectionCard>
    </AdminPage>
  );
}

const PLACES = [
  ["tamil_nadu", "Tamil Nadu"], ["kerala", "Kerala"], ["karnataka", "Karnataka"],
  ["andhra_telangana", "Andhra & Telangana"], ["others", "Others"],
] as const;
const DAYS_PER_PAGE = 31;

/** Every month from `first` to today, newest first, as date ranges. */
function monthsSince(first: string): { label: string; range: Range }[] {
  const today = istToday();
  const out: { label: string; range: Range }[] = [];
  let [y, m] = today.split("-").map(Number);
  while (out.length < 12) {
    const from = `${y}-${String(m).padStart(2, "0")}-01`;
    const last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
    if (last < first) break;
    out.push({
      label: new Date(`${from}T00:00:00Z`).toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" }),
      range: { from, to: last > today ? today : last },
    });
    if (--m === 0) { m = 12; y -= 1; }
  }
  return out;
}

function DailyTable({ range, report, onRange, onSaved, onError }: {
  range: Range;
  report: { data: any; loading: boolean };
  onRange: (r: Range) => void;
  onSaved: () => void;
  onError: (message: string) => void;
}) {
  const [page, setPage] = useState(0);
  const { data, loading } = report;
  const days: any[] = data?.rows ?? [];
  const first: string = data?.first_day ?? istToday();
  // A report covers a year at most.
  const all = { from: first > shiftDays(istToday(), -366) ? first : shiftDays(istToday(), -366), to: istToday() };
  const tabs = data ? [{ label: "All", range: all }, ...monthsSince(first)] : [];
  // A shorter range can leave the page number past the end.
  const current = Math.min(page, Math.max(0, Math.ceil(days.length / DAYS_PER_PAGE) - 1));
  const file = (format: string) => ({
    path: `/api/admin/insights/ad_daily?${buildQuery(range, { format })}`,
    filename: `influnet-ads-daily-${range.from}-to-${range.to}.${format}`,
  });

  return (
    <SectionCard
      eyebrow="Day by day"
      title="Spend and new users"
      bodyClassName="px-0 sm:px-0"
      action={
        <div className="flex flex-wrap gap-1.5">
          <ExportButton {...file("csv")} />
          <ExportButton {...file("xlsx")} label="Excel" />
          <ExportButton {...file("pdf")} label="PDF" />
        </div>
      }
    >
      <div className="flex gap-1.5 overflow-x-auto px-5 pb-3 sm:px-6">
        {tabs.map((m) => {
          const on = m.range.from === range.from && m.range.to === range.to;
          return (
            <Button key={m.label} size="sm" variant={on ? "brand" : "surface"} aria-pressed={on} className="shrink-0" onClick={() => { setPage(0); onRange(m.range); }}>
              {m.label}
            </Button>
          );
        })}
      </div>
      <DataTable
        // The old rows stay up while a saved amount reloads, so the next box keeps its focus.
        loading={loading && !data}
        rows={days.length ? [{ ...data.totals, id: "total" }, ...days.slice(current * DAYS_PER_PAGE, (current + 1) * DAYS_PER_PAGE).map((d) => ({ ...d, id: d.day }))] : []}
        total={days.length}
        page={current}
        pageSize={DAYS_PER_PAGE}
        onPage={setPage}
        columns={[
          { key: "day", label: "Date", className: "whitespace-nowrap", render: (r: any) => (r.day ? dateOnly(r.day) : <b className="text-content">Total</b>) },
          { key: "new_users", label: "New users", align: "right", render: (r: any) => nf.format(r.new_users) },
          { key: "spend_paise", label: "Amount spent (₹)", align: "right", render: (r: any) => (r.day ? <AmountCell key={`${r.day}:${r.spend_paise}`} row={r} onSaved={onSaved} onError={onError} /> : rupees(r.spend_paise)) },
          { key: "cpr_paise", label: "CPR (₹)", align: "right", render: (r: any) => (r.cpr_paise == null ? "—" : `₹${nf.format(r.cpr_paise / 100)}`) },
          ...PLACES.map(([key, label]) => ({ key, label, align: "right" as const, render: (r: any) => nf.format(r[key]) })),
        ]}
      />
      <p className="px-5 pt-3 text-xs text-content-muted sm:px-6">
        CPR is the amount spent divided by that day&apos;s new users. Places come from the state on each profile; Others includes profiles with no state yet.
      </p>
    </SectionCard>
  );
}

/** The day's amount, typed in place. A day made of several entries is edited in the list below. */
function AmountCell({ row, onSaved, onError }: { row: any; onSaved: () => void; onError: (message: string) => void }) {
  const saved = row.spend_paise == null ? "" : String(row.spend_paise / 100);
  const [text, setText] = useState(saved);
  const [busy, setBusy] = useState(false);
  if (row.entries > 1 || (row.entries === 1 && row.spend_paise == null)) {
    return <span title={`${row.entries} entries, listed below`}>{row.spend_paise == null ? "—" : `${rupees(row.spend_paise)} · ${row.entries} entries`}</span>;
  }

  const save = async () => {
    const clean = text.trim();
    if (clean === saved || busy) return;
    const cleared = clean === "" || Number(clean) === 0;
    if (cleared && !row.entry_id) return setText(saved);
    if (cleared && !window.confirm(`Remove the amount for ${dateOnly(row.day)}?`)) return setText(saved);
    const amount_paise = cleared ? null : toPaise(clean);
    if (!cleared && amount_paise === null) return onError("Enter the amount spent, like 1500 or 1500.50.");
    setBusy(true);
    const res = await apiFetch("/api/admin/ads", {
      method: cleared ? "DELETE" : row.entry_id ? "PATCH" : "POST",
      body: JSON.stringify(
        cleared ? { id: row.entry_id } : row.entry_id ? { id: row.entry_id, amount_paise } : { spent_on: row.day, platform: "other", amount_paise },
      ),
    });
    setBusy(false);
    onError(res.ok ? "" : res.error || "Could not save this spend.");
    if (res.ok) onSaved();
  };

  return (
    <Input
      inputMode="decimal"
      placeholder="Enter amount"
      aria-label={`Amount spent on ${dateOnly(row.day)}`}
      value={text}
      disabled={busy}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => void save()}
      onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
      className="ml-auto h-8 w-32 text-right text-xs tabular-nums"
    />
  );
}

function SpendForm({ entry, onDone, onCancel }: { entry: any; onDone: () => void; onCancel: () => void }) {
  const text = (v: unknown) => (v == null ? "" : String(v));
  const [f, setF] = useState({
    spent_on: entry.spent_on ? String(entry.spent_on).slice(0, 10) : istToday(), platform: entry.platform ?? "meta", campaign: text(entry.campaign),
    amount: entry.amount_paise ? String(entry.amount_paise / 100) : "", impressions: text(entry.impressions),
    clicks: text(entry.clicks), signups: text(entry.signups), note: text(entry.note),
  });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const set = (k: keyof typeof f) => (v: string) => setF((p) => ({ ...p, [k]: v }));

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const amount_paise = toPaise(f.amount);
    const [impressions, clicks, signups] = [f.impressions, f.clicks, f.signups].map(toCount);
    if (amount_paise === null) return setErr("Enter the amount spent, like 1500 or 1500.50.");
    if ([impressions, clicks, signups].includes(undefined)) return setErr("Views, clicks and signups must be whole numbers.");
    setBusy(true);
    setErr("");
    const res = await apiFetch("/api/admin/ads", {
      method: entry.id ? "PATCH" : "POST",
      body: JSON.stringify({
        ...(entry.id ? { id: entry.id } : {}), spent_on: f.spent_on, platform: f.platform, amount_paise,
        campaign: f.campaign.trim() || null, note: f.note.trim() || null, impressions, clicks, signups,
      }),
    });
    setBusy(false);
    if (!res.ok) return setErr(res.error || "Could not save this spend.");
    onDone();
  };

  return (
    <SectionCard eyebrow={entry.id ? "Edit" : "New"} title={entry.id ? "Change this entry" : "Add ad spend"}>
      <form onSubmit={save} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Labeled label="Day"><Input type="date" max={istToday()} value={f.spent_on} onChange={(e) => set("spent_on")(e.target.value)} /></Labeled>
        <Labeled label="Platform"><Select value={f.platform} onChange={set("platform")} options={PLATFORMS} /></Labeled>
        <Labeled label="Spent (₹)"><Input inputMode="decimal" value={f.amount} onChange={(e) => set("amount")(e.target.value)} /></Labeled>
        <Labeled label="Campaign (optional)"><Input maxLength={160} value={f.campaign} onChange={(e) => set("campaign")(e.target.value)} /></Labeled>
        <Labeled label="Views (optional)"><Input inputMode="numeric" value={f.impressions} onChange={(e) => set("impressions")(e.target.value)} /></Labeled>
        <Labeled label="Clicks (optional)"><Input inputMode="numeric" value={f.clicks} onChange={(e) => set("clicks")(e.target.value)} /></Labeled>
        <Labeled label="Signups it reported (optional)"><Input inputMode="numeric" value={f.signups} onChange={(e) => set("signups")(e.target.value)} /></Labeled>
        <Labeled label="Note (optional)"><Input maxLength={500} value={f.note} onChange={(e) => set("note")(e.target.value)} /></Labeled>
        {err && <p role="alert" className="text-sm font-semibold text-danger sm:col-span-2 lg:col-span-4">{err}</p>}
        <div className="flex gap-2 sm:col-span-2 lg:col-span-4">
          <Button type="submit" variant="brand" size="lg" disabled={busy}>{busy ? "Saving…" : "Save"}</Button>
          <Button type="button" variant="surface" size="lg" onClick={onCancel}>Cancel</Button>
        </div>
      </form>
    </SectionCard>
  );
}
