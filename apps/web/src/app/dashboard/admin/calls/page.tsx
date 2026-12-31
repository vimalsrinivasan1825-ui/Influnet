"use client";

/** Every call the team makes or takes, what came of it, and who is owed a call back. */
import { useState } from "react";
import { Check, Phone, Plus, Trash2 } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { BarChart, CHART_COLORS } from "@/components/ui/chart";
import {
  AdminPage, Badge, Button, DataTable, DateRangeBar, ExportButton, Input, KpiRow, SectionCard, StatRows,
  buildQuery, dateOnly, dateTime, defaultRange, nf, useInsight,
} from "@/components/dashboard/admin/kit";
import { Labeled, SearchBox, Select, toCount } from "@/components/dashboard/admin/form";

const OUTCOMES = {
  connected: "Spoke to them", converted: "Said yes", call_back: "Call back", no_answer: "No answer",
  busy: "Busy", not_interested: "Not interested", wrong_number: "Wrong number",
};
const PURPOSES = {
  onboarding: "Onboarding", sales: "Sales", renewal: "Pro renewal", payment: "Payment", support: "Support", first_collab: "First collab", other: "Other",
};
const VARIANT: Record<string, any> = {
  connected: "info", converted: "success", call_back: "warning", not_interested: "danger", wrong_number: "danger",
};

export default function CallsPage() {
  const [range, setRange] = useState(defaultRange(30));
  const [outcome, setOutcome] = useState("");
  const [purpose, setPurpose] = useState("");
  const [due, setDue] = useState(false);
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [adding, setAdding] = useState(false);
  const [note, setNote] = useState("");
  const params = { outcome, purpose, due: due ? 1 : "", search: query, limit: 50, offset: page * 50 };
  const { data, loading, error, reload } = useInsight<any>("calls", range, params);
  const s = data?.summary ?? {};

  const change = async (method: "PATCH" | "DELETE", body: Record<string, unknown>) => {
    setNote("");
    const res = await apiFetch("/api/admin/calls", { method, body: JSON.stringify(body) });
    if (!res.ok) setNote(res.error || "Could not save that.");
    reload();
  };

  const series = (data?.series ?? []).map((r: any) => ({
    name: new Date(r.day).toLocaleDateString("en-IN", { day: "numeric", month: "short" }), Reached: r.reached, Missed: r.missed,
  }));

  return (
    <AdminPage
      eyebrow="Influnet dashboard"
      title="Call tracking"
      subtitle="Calls with creators and brands, what came of them, and who to call back"
      icon={<Phone />}
      error={error}
      actions={
        <DateRangeBar
          range={range}
          onChange={(r) => { setRange(r); setPage(0); }}
          onRefresh={reload}
          right={
            <>
              <ExportButton path={`/api/admin/insights/calls?${buildQuery(range, { ...params, limit: 500, offset: 0, format: "csv" })}`} filename={`influnet-calls-${range.from}.csv`} />
              <Button variant="brand" size="lg" onClick={() => setAdding((v) => !v)}><Plus /> Log a call</Button>
            </>
          }
        />
      }
    >
      <KpiRow
        loading={loading}
        columns={5}
        items={[
          { label: "Calls", value: nf.format(s.calls ?? 0) },
          { label: "Reached", value: nf.format(s.reached ?? 0), tone: "info", hint: s.calls ? `${Math.round((s.reached / s.calls) * 100)}% of calls` : undefined },
          { label: "Said yes", value: nf.format(s.converted ?? 0), tone: "success" },
          { label: "Minutes on calls", value: nf.format(s.minutes ?? 0), tone: "neutral" },
          { label: "Call backs due", value: nf.format(s.due ?? 0), tone: s.due > 0 ? "warning" : "success", hint: "Up to today" },
        ]}
      />
      {adding && <LogCall onDone={() => { setAdding(false); reload(); }} />}
      {note && <p role="alert" className="text-sm font-semibold text-danger">{note}</p>}

      <div className="grid gap-4 lg:grid-cols-3">
        <SectionCard eyebrow="Trend" title="Calls per day" className="lg:col-span-2">
          {series.length === 0 ? (
            <p className="py-12 text-center text-sm text-content-muted">No calls in this range.</p>
          ) : (
            <BarChart
              data={series}
              config={{ Reached: { label: "Reached", color: CHART_COLORS[2] }, Missed: { label: "Not reached", color: CHART_COLORS[6] } }}
              bars={[{ dataKey: "Reached", color: CHART_COLORS[2], stackId: "c" }, { dataKey: "Missed", color: CHART_COLORS[6], stackId: "c" }]}
              stacked
              height={220}
            />
          )}
        </SectionCard>
        <SectionCard eyebrow="Split" title="What came of them">
          <StatRows rows={(data?.by_outcome ?? []).map((r: any) => ({ label: (OUTCOMES as any)[r.key] ?? r.key, value: r.count }))} />
        </SectionCard>
      </div>

      {(data?.by_caller?.length ?? 0) > 1 && (
        <SectionCard eyebrow="Team" title="Who called">
          <StatRows rows={data.by_caller.map((r: any) => ({ label: `${r.name ?? "Unknown"} (${r.converted} said yes)`, value: r.calls }))} />
        </SectionCard>
      )}

      <SectionCard
        eyebrow={`${nf.format(data?.total ?? 0)} calls`}
        title="Call log"
        bodyClassName="px-0 sm:px-0"
        action={
          <div className="flex flex-wrap items-center gap-2">
            <SearchBox placeholder="Name, phone, notes…" onSearch={(q) => { setPage(0); setQuery(q); }} />
            <Button variant={due ? "brand" : "surface"} size="sm" onClick={() => { setDue((v) => !v); setPage(0); }}>Call back due</Button>
            <Select compact all="Any result" aria-label="Result" value={outcome} options={OUTCOMES} onChange={(v) => { setOutcome(v); setPage(0); }} />
            <Select compact all="Any reason" aria-label="Reason" value={purpose} options={PURPOSES} onChange={(v) => { setPurpose(v); setPage(0); }} />
          </div>
        }
      >
        <DataTable
          loading={loading}
          rows={data?.rows ?? []}
          total={data?.total}
          page={page}
          onPage={setPage}
          columns={[
            { key: "called_at", label: "When", render: (r: any) => (
              <div>
                <p className="whitespace-nowrap text-sm text-content">{dateTime(r.called_at)}</p>
                <p className="text-xs text-content-muted">{r.direction === "incoming" ? "They called" : "We called"}{r.duration_minutes ? ` · ${r.duration_minutes} min` : ""}</p>
              </div>
            ) },
            { key: "contact_name", label: "With", render: (r: any) => (
              <div className="min-w-0">
                <p className="truncate font-semibold text-content">{r.contact_name}</p>
                <p className="truncate text-xs text-content-muted">{r.contact_phone || r.user_email || "No account linked"}</p>
              </div>
            ) },
            { key: "purpose", label: "About", render: (r: any) => (PURPOSES as any)[r.purpose] ?? r.purpose },
            { key: "outcome", label: "Result", render: (r: any) => <Badge size="sm" variant={VARIANT[r.outcome] ?? "neutral"}>{(OUTCOMES as any)[r.outcome] ?? r.outcome}</Badge> },
            { key: "notes", label: "Notes", render: (r: any) => <span className="line-clamp-2 max-w-64 text-xs text-content-soft" title={r.notes ?? undefined}>{r.notes || "—"}</span> },
            { key: "follow_up_on", label: "Call back", render: (r: any) => (
              r.follow_up_on ? (
                <div className="flex items-center gap-2">
                  <span className={r.follow_up_done ? "text-content-muted line-through" : r.follow_up_due ? "font-bold text-warn" : ""}>{dateOnly(r.follow_up_on)}</span>
                  {!r.follow_up_done && (
                    <Button variant="surface" size="sm" onClick={(e) => { e.stopPropagation(); void change("PATCH", { id: r.id, follow_up_done: true }); }}><Check /> Done</Button>
                  )}
                </div>
              ) : "—"
            ) },
            { key: "called_by_name", label: "By", render: (r: any) => r.called_by_name || "—" },
            { key: "del", label: "", align: "right", render: (r: any) => (
              <Button variant="ghost" size="icon-sm" aria-label={`Delete the call with ${r.contact_name}`} onClick={(e) => {
                e.stopPropagation();
                if (window.confirm(`Delete this call with ${r.contact_name}? This cannot be undone.`)) void change("DELETE", { id: r.id });
              }}><Trash2 /></Button>
            ) },
          ]}
          empty={
            <div className="px-6 py-12 text-center">
              <p className="text-sm font-semibold text-content">No calls here.</p>
              <p className="mt-1 text-sm text-content-muted">Log each call as you finish it, and set a date if you promised to call back.</p>
            </div>
          }
        />
      </SectionCard>
    </AdminPage>
  );
}

function LogCall({ onDone }: { onDone: () => void }) {
  const [f, setF] = useState({ contact_name: "", contact_phone: "", email: "", direction: "outgoing", purpose: "sales", outcome: "connected", minutes: "", follow_up_on: "", notes: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const set = (k: keyof typeof f) => (v: string) => setF((p) => ({ ...p, [k]: v }));

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const minutes = toCount(f.minutes);
    if (!f.contact_name.trim()) return setErr("Who was the call with?");
    if (minutes === undefined) return setErr("Enter the minutes as a whole number.");
    setBusy(true);
    setErr("");
    const res = await apiFetch("/api/admin/calls", {
      method: "POST",
      body: JSON.stringify({
        contact_name: f.contact_name, contact_phone: f.contact_phone || undefined, email: f.email.trim() || undefined,
        direction: f.direction, purpose: f.purpose, outcome: f.outcome, duration_minutes: minutes,
        follow_up_on: f.follow_up_on || null, notes: f.notes || undefined,
      }),
    });
    setBusy(false);
    if (!res.ok) return setErr(res.error || "Could not save this call.");
    onDone();
  };

  return (
    <SectionCard eyebrow="New" title="Log a call">
      <form onSubmit={save} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Labeled label="Spoke with"><Input autoFocus value={f.contact_name} maxLength={120} onChange={(e) => set("contact_name")(e.target.value)} /></Labeled>
        <Labeled label="Phone (optional)"><Input value={f.contact_phone} maxLength={40} onChange={(e) => set("contact_phone")(e.target.value)} /></Labeled>
        <Labeled label="Account email (links the call)" className="lg:col-span-2"><Input type="email" value={f.email} onChange={(e) => set("email")(e.target.value)} /></Labeled>
        <Labeled label="Who called"><Select value={f.direction} onChange={set("direction")} options={{ outgoing: "We called", incoming: "They called" }} /></Labeled>
        <Labeled label="About"><Select value={f.purpose} onChange={set("purpose")} options={PURPOSES} /></Labeled>
        <Labeled label="Result"><Select value={f.outcome} onChange={set("outcome")} options={OUTCOMES} /></Labeled>
        <Labeled label="Minutes"><Input inputMode="numeric" value={f.minutes} onChange={(e) => set("minutes")(e.target.value)} /></Labeled>
        <Labeled label="Notes" className="sm:col-span-2 lg:col-span-3"><Input value={f.notes} maxLength={2000} onChange={(e) => set("notes")(e.target.value)} /></Labeled>
        <Labeled label="Call back on"><Input type="date" value={f.follow_up_on} onChange={(e) => set("follow_up_on")(e.target.value)} /></Labeled>
        {err && <p role="alert" className="text-sm font-semibold text-danger sm:col-span-2 lg:col-span-4">{err}</p>}
        <div className="sm:col-span-2 lg:col-span-4"><Button type="submit" variant="brand" size="lg" disabled={busy}>{busy ? "Saving…" : "Save call"}</Button></div>
      </form>
    </SectionCard>
  );
}
