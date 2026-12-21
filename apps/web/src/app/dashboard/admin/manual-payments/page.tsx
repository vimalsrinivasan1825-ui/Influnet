"use client";

/** Payments that arrived outside Razorpay, written down so the totals are whole. */
import { useState } from "react";
import { HandCoins, Plus } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import {
  AdminPage, Badge, Button, DataTable, DateRangeBar, ExportButton, Input, KpiRow, SectionCard, StatRows,
  buildQuery, dateOnly, defaultRange, istToday, nf, rupees, shiftDays, useInsight,
} from "@/components/dashboard/admin/kit";
import { Labeled, SearchBox, Select, toPaise } from "@/components/dashboard/admin/form";

const METHODS = { upi: "UPI", bank_transfer: "Bank transfer", cash: "Cash", cheque: "Cheque", card: "Card", other: "Other" };
const PURPOSES = { pro: "Pro plan", project: "Project", event: "Event", other: "Other" };

export default function ManualPaymentsPage() {
  const [range, setRange] = useState(defaultRange(30));
  const [method, setMethod] = useState("");
  const [purpose, setPurpose] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [adding, setAdding] = useState(false);
  const [note, setNote] = useState("");
  const params = { method, purpose, search: query, limit: 50, offset: page * 50 };
  const { data, loading, error, reload } = useInsight<any>("manual_payments", range, params);
  const s = data?.summary ?? {};

  const voidPayment = async (r: any) => {
    const reason = window.prompt(`Void ${rupees(r.amount_paise)} from ${r.payer_name}? It stays in the list but stops counting. Why?`);
    if (!reason?.trim()) return;
    const res = await apiFetch("/api/admin/manual-payments", { method: "DELETE", body: JSON.stringify({ id: r.id, reason: reason.trim() }) });
    setNote(res.ok ? (r.pro_until ? "Payment voided. The Pro plan it gave is still on. End it from Premium subscribers if needed." : "Payment voided.") : res.error || "Could not void that.");
    reload();
  };

  return (
    <AdminPage
      eyebrow="Influnet dashboard"
      title="Manual payments"
      subtitle="Money that came by UPI, bank transfer or cash instead of online checkout"
      icon={<HandCoins />}
      error={error}
      actions={
        <DateRangeBar
          range={range}
          onChange={(r) => { setRange(r); setPage(0); }}
          onRefresh={reload}
          right={
            <>
              <ExportButton path={`/api/admin/insights/manual_payments?${buildQuery(range, { ...params, limit: 500, offset: 0, format: "csv" })}`} filename={`influnet-manual-payments-${range.from}.csv`} />
              <Button variant="brand" size="lg" onClick={() => setAdding((v) => !v)}><Plus /> Record payment</Button>
            </>
          }
        />
      }
    >
      <KpiRow
        loading={loading}
        items={[
          { label: "Received", value: rupees(s.amount_paise), tone: "success" },
          { label: "Payments", value: nf.format(s.payments ?? 0) },
          { label: "For Pro", value: rupees(s.pro_paise), tone: "warning", hint: `${nf.format(s.pro_payments ?? 0)} payments` },
          { label: "Voided", value: nf.format(s.voided ?? 0), tone: "neutral", hint: "Not counted" },
        ]}
      />
      {adding && <RecordPayment onDone={(msg) => { setAdding(false); setNote(msg); reload(); }} />}
      {note && <p role="status" className="text-sm font-semibold text-content">{note}</p>}

      <div className="grid gap-4 lg:grid-cols-2">
        <SectionCard eyebrow="Split" title="How it was paid">
          <StatRows formatter={(v) => rupees(v)} rows={(data?.by_method ?? []).map((r: any) => ({ label: `${(METHODS as any)[r.key] ?? r.key} (${r.count})`, value: r.amount_paise }))} />
        </SectionCard>
        <SectionCard eyebrow="Split" title="What it was for">
          <StatRows formatter={(v) => rupees(v)} rows={(data?.by_purpose ?? []).map((r: any) => ({ label: `${(PURPOSES as any)[r.key] ?? r.key} (${r.count})`, value: r.amount_paise }))} />
        </SectionCard>
      </div>

      <SectionCard
        eyebrow={`${nf.format(data?.total ?? 0)} payments`}
        title="Payments"
        bodyClassName="px-0 sm:px-0"
        action={
          <div className="flex flex-wrap items-center gap-2">
            <SearchBox placeholder="Name, reference…" onSearch={(q) => { setPage(0); setQuery(q); }} />
            <Select compact all="Any method" aria-label="Method" value={method} options={METHODS} onChange={(v) => { setMethod(v); setPage(0); }} />
            <Select compact all="Any purpose" aria-label="Purpose" value={purpose} options={PURPOSES} onChange={(v) => { setPurpose(v); setPage(0); }} />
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
            { key: "paid_on", label: "Paid on", render: (r: any) => dateOnly(r.paid_on) },
            { key: "payer_name", label: "From", render: (r: any) => (
              <div className="min-w-0">
                <p className={`truncate font-semibold ${r.voided_at ? "text-content-muted line-through" : "text-content"}`}>{r.payer_name}</p>
                <p className="truncate text-xs text-content-muted">{r.user_email || r.note || "No account linked"}</p>
              </div>
            ) },
            { key: "purpose", label: "For", render: (r: any) => (
              <div>
                <p className="text-sm text-content">{(PURPOSES as any)[r.purpose] ?? r.purpose}</p>
                {r.pro_until && <p className="text-xs text-content-muted">Pro to {dateOnly(r.pro_until)}</p>}
              </div>
            ) },
            { key: "method", label: "Method", render: (r: any) => (
              <div>
                <p className="text-sm text-content">{(METHODS as any)[r.method] ?? r.method}</p>
                {r.reference && <p className="font-mono text-[0.6875rem] text-content-muted">{r.reference}</p>}
              </div>
            ) },
            { key: "recorded_by_name", label: "Recorded by", render: (r: any) => r.recorded_by_name || "—" },
            { key: "amount_paise", label: "Amount", align: "right", render: (r: any) => rupees(r.amount_paise) },
            { key: "act", label: "", align: "right", render: (r: any) => (
              r.voided_at
                ? <Badge size="sm" variant="neutral" title={r.void_reason ?? undefined}>Voided</Badge>
                : <Button variant="surface" size="sm" onClick={(e) => { e.stopPropagation(); void voidPayment(r); }}>Void</Button>
            ) },
          ]}
          empty={
            <div className="px-6 py-12 text-center">
              <p className="text-sm font-semibold text-content">No manual payments here.</p>
              <p className="mt-1 text-sm text-content-muted">Record a payment when money reaches you outside the online checkout.</p>
            </div>
          }
        />
      </SectionCard>
    </AdminPage>
  );
}

function RecordPayment({ onDone }: { onDone: (message: string) => void }) {
  const [f, setF] = useState({ email: "", payer_name: "", purpose: "pro", project_id: "", amount: "", method: "upi", reference: "", paid_on: istToday(), pro_until: shiftDays(istToday(), 30), note: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const set = (k: keyof typeof f) => (v: string) => setF((p) => ({ ...p, [k]: v }));
  const pro = f.purpose === "pro";

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const amount_paise = toPaise(f.amount);
    if (!f.email.trim() && !f.payer_name.trim()) return setErr("Who paid? Enter a name or their account email.");
    if (amount_paise === null) return setErr("Enter the amount received, like 499 or 499.50.");
    if (f.purpose === "project" && f.project_id && !/^\d+$/.test(f.project_id)) return setErr("The project number is digits only.");
    setBusy(true);
    setErr("");
    const res = await apiFetch<{ pro: boolean }>("/api/admin/manual-payments", {
      method: "POST",
      body: JSON.stringify({
        email: f.email.trim() || undefined, payer_name: f.payer_name.trim() || undefined, purpose: f.purpose, amount_paise,
        method: f.method, reference: f.reference.trim() || undefined, paid_on: f.paid_on, note: f.note.trim() || undefined,
        project_id: f.purpose === "project" && f.project_id ? Number(f.project_id) : null,
        pro_until: pro && f.pro_until ? f.pro_until : null,
      }),
    });
    setBusy(false);
    if (!res.ok) return setErr(res.error || "Could not save this payment.");
    onDone(res.data?.pro ? "Payment recorded and Pro is on." : "Payment recorded.");
  };

  return (
    <SectionCard eyebrow="New" title="Record a payment you received">
      <form onSubmit={save} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Labeled label="Account email"><Input autoFocus type="email" value={f.email} onChange={(e) => set("email")(e.target.value)} /></Labeled>
        <Labeled label="Paid by (if no account)"><Input maxLength={120} value={f.payer_name} onChange={(e) => set("payer_name")(e.target.value)} /></Labeled>
        <Labeled label="Amount (₹)"><Input inputMode="decimal" value={f.amount} onChange={(e) => set("amount")(e.target.value)} /></Labeled>
        <Labeled label="Paid on"><Input type="date" max={istToday()} value={f.paid_on} onChange={(e) => set("paid_on")(e.target.value)} /></Labeled>
        <Labeled label="Method"><Select value={f.method} onChange={set("method")} options={METHODS} /></Labeled>
        <Labeled label="Reference (UPI or bank)"><Input maxLength={120} value={f.reference} onChange={(e) => set("reference")(e.target.value)} /></Labeled>
        <Labeled label="For"><Select value={f.purpose} onChange={set("purpose")} options={PURPOSES} /></Labeled>
        {pro && <Labeled label="Give Pro until (empty for none)"><Input type="date" min={istToday()} value={f.pro_until} onChange={(e) => set("pro_until")(e.target.value)} /></Labeled>}
        {f.purpose === "project" && <Labeled label="Project number (optional)"><Input inputMode="numeric" value={f.project_id} onChange={(e) => set("project_id")(e.target.value)} /></Labeled>}
        <Labeled label="Note (optional)" className="sm:col-span-2 lg:col-span-4"><Input maxLength={500} value={f.note} onChange={(e) => set("note")(e.target.value)} /></Labeled>
        {f.purpose === "project" && <p className="text-xs text-content-muted sm:col-span-2 lg:col-span-4">This does not unlock the project&apos;s payment step. Only an online payment does.</p>}
        {err && <p role="alert" className="text-sm font-semibold text-danger sm:col-span-2 lg:col-span-4">{err}</p>}
        <div className="sm:col-span-2 lg:col-span-4"><Button type="submit" variant="brand" size="lg" disabled={busy}>{busy ? "Saving…" : "Save payment"}</Button></div>
      </form>
    </SectionCard>
  );
}
