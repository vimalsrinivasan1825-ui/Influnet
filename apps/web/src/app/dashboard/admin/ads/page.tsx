"use client";

/** What was spent on advertising, typed in per day and platform, against new accounts. */
import { useState } from "react";
import { BadgeIndianRupee, Pencil, Plus, Trash2 } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { BarChart, CHART_COLORS } from "@/components/ui/chart";
import {
  AdminPage, Button, DataTable, DateRangeBar, ExportButton, Input, KpiRow, SectionCard, StatRows,
  buildQuery, dateOnly, defaultRange, istToday, nf, rupees, useInsight,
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
  const s = data?.summary ?? {};

  const remove = async (r: any) => {
    if (!window.confirm(`Delete ${rupees(r.amount_paise)} on ${dateOnly(r.spent_on)}? This cannot be undone.`)) return;
    const res = await apiFetch("/api/admin/ads", { method: "DELETE", body: JSON.stringify({ id: r.id }) });
    setNote(res.ok ? "" : res.error || "Could not delete that.");
    reload();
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
      error={error}
      actions={
        <DateRangeBar
          range={range}
          onChange={(r) => { setRange(r); setPage(0); }}
          onRefresh={reload}
          right={
            <>
              <ExportButton path={`/api/admin/insights/ad_spend?${buildQuery(range, { ...params, limit: 500, offset: 0, format: "csv" })}`} filename={`influnet-ad-spend-${range.from}.csv`} />
              <Button variant="brand" size="lg" onClick={() => setEditing(editing ? null : {})}><Plus /> Add spend</Button>
            </>
          }
        />
      }
    >
      <KpiRow
        loading={loading}
        columns={5}
        items={[
          { label: "Spent", value: rupees(s.spend_paise), tone: "warning" },
          { label: "New accounts", value: nf.format(s.new_accounts ?? 0), tone: "success", hint: "From everywhere, not only ads" },
          { label: "Cost per new account", value: s.cost_per_account_paise != null ? rupees(s.cost_per_account_paise) : "—", tone: "info" },
          { label: "Clicks", value: nf.format(s.clicks ?? 0), tone: "neutral" },
          { label: "Cost per ad signup", value: s.cost_per_reported_signup_paise != null ? rupees(s.cost_per_reported_signup_paise) : "—", tone: "neutral", hint: `${nf.format(s.reported_signups ?? 0)} reported by the platforms` },
        ]}
      />
      {editing && <SpendForm key={editing.id ?? "new"} entry={editing} onDone={() => { setEditing(null); reload(); }} onCancel={() => setEditing(null)} />}
      {note && <p role="alert" className="text-sm font-semibold text-danger">{note}</p>}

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
