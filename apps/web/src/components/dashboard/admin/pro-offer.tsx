"use client";

/**
 * The special price for Pro (migration 280): what it is, who has taken it, and the
 * switch. Customers are never shown that it is limited.
 */
import { useCallback, useEffect, useState } from "react";
import { Loader2, Settings2 } from "lucide-react";
import { formatPrice, periodLength } from "@influnet/core";
import { apiFetch } from "@/lib/api-client";
import { Badge, Button, Input, SectionCard, dateTime, nf } from "@/components/dashboard/admin/kit";
import { Dialog, Labeled } from "@/components/dashboard/admin/pro-requests";

interface Offer {
  enabled: boolean;
  price_paise: number | null;
  period_days: number;
  max_customers: number;
  ends_at: string | null;
  paid: number;
  held: number;
  open: boolean;
}
interface State { offer: Offer; normal: { price_paise: number | null; period_days: number }; gst_percent?: number; can_edit: boolean }

const price = (p: number | null) => (typeof p === "number" ? formatPrice(p) : "the set price");

export function ProOffer() {
  const [state, setState] = useState<State | null>(null);
  const [editing, setEditing] = useState(false);
  const [err, setErr] = useState("");

  const load = useCallback(async () => {
    const r = await apiFetch<State>("/api/admin/subscriptions/offer");
    if (r.ok && r.data) { setState(r.data); setErr(""); } else setErr(r.error || "Could not load the offer");
  }, []);
  useEffect(() => { void load(); }, [load]);

  const o = state?.offer;
  const status = !o ? null
    : o.open ? { label: "On", variant: "success" as const }
    : !o.enabled ? { label: "Off", variant: "neutral" as const }
    : o.paid + o.held >= o.max_customers ? { label: "All places taken", variant: "warning" as const }
    : { label: "Ended", variant: "warning" as const };

  return (
    <SectionCard
      eyebrow="Special price"
      title="Pro offer"
      action={state?.can_edit && <Button variant="surface" size="lg" onClick={() => setEditing(true)}><Settings2 /> Change</Button>}
    >
      {err && <p role="alert" className="text-sm font-semibold text-danger">{err}</p>}
      {!o || !status ? (!err && <p className="text-sm text-content-muted">Loading…</p>) : (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Badge size="sm" variant={status.variant}>{status.label}</Badge>
            <p className="text-sm text-content">
              {price(o.price_paise)}{state.gst_percent ? ` + ${state.gst_percent}% GST` : ""} for {periodLength(o.period_days)}, for the first {nf.format(o.max_customers)} customers
              {o.ends_at && `, until ${dateTime(o.ends_at)}`}
            </p>
          </div>
          <p className="text-sm text-content-soft">
            <b className="font-semibold tabular-nums text-content">{nf.format(o.paid)}</b> bought it
            {o.held > 0 && <>, {nf.format(o.held)} paying now</>}. Everyone else pays {price(state.normal.price_paise)} for {periodLength(state.normal.period_days)}.
          </p>
        </div>
      )}
      {editing && state && <OfferDialog state={state} onClose={() => setEditing(false)} onSaved={async () => { setEditing(false); await load(); }} />}
    </SectionCard>
  );
}

function OfferDialog({ state, onClose, onSaved }: { state: State; onClose: () => void; onSaved: () => Promise<void> }) {
  const o = state.offer;
  const [enabled, setEnabled] = useState(o.enabled);
  const [amount, setAmount] = useState(String((o.price_paise ?? 0) / 100));
  const [days, setDays] = useState(String(o.period_days));
  const [limit, setLimit] = useState(String(o.max_customers));
  // Read and saved as a calendar day in India, ending at its last moment.
  const [ends, setEnds] = useState(o.ends_at ? new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date(o.ends_at)) : "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function save() {
    if (enabled && !o.enabled && !window.confirm(`Switch the offer on?\n\nEvery creator without Pro is shown ₹${Number(amount).toLocaleString("en-IN")} for ${periodLength(Number(days))} straight away.`)) return;
    setBusy(true);
    setErr("");
    const r = await apiFetch("/api/admin/subscriptions/offer", {
      method: "PUT",
      body: JSON.stringify({
        enabled, price_paise: Math.round(Number(amount) * 100), period_days: Number(days),
        max_customers: Number(limit), ends_at: ends ? `${ends}T23:59:59+05:30` : null,
      }),
    });
    if (r.ok) await onSaved();
    else setErr(r.error || "Could not save");
    setBusy(false);
  }

  return (
    <Dialog title="Pro offer" busy={busy} onClose={onClose}>
      <label className="flex items-center gap-2.5 text-sm font-semibold text-content">
        <input type="checkbox" checked={enabled} disabled={busy} onChange={(e) => setEnabled(e.target.checked)} className="size-4 accent-[var(--brand)]" />
        Offer is on
      </label>
      <fieldset disabled={busy} className="grid gap-3 sm:grid-cols-2">
        <Labeled label="Price before GST (₹)"><Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></Labeled>
        <Labeled label="Days of Pro"><Input inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value)} /></Labeled>
        <Labeled label="How many customers"><Input inputMode="numeric" value={limit} onChange={(e) => setLimit(e.target.value)} /></Labeled>
        <Labeled label="Last day (optional)"><Input type="date" value={ends} onChange={(e) => setEnds(e.target.value)} /></Labeled>
      </fieldset>
      <p className="text-xs text-content-muted">
        {state.gst_percent ? `${state.gst_percent}% GST is added: they pay ${formatPrice(Math.round(Number(amount || 0) * (100 + state.gst_percent)))}. ` : ""}Each customer can have it once. When the places are taken or it is switched off, new buyers see the normal price, and
        anyone in the middle of paying keeps the price they were shown.
      </p>
      {err && <p role="alert" className="text-sm font-semibold text-danger">{err}</p>}
      <Button variant="brand" size="xl" disabled={busy} onClick={() => void save()}>{busy && <Loader2 className="animate-spin" />} Save</Button>
    </Dialog>
  );
}
