"use client";

/**
 * Pro requests (migrations 212, 236). Open one to send its payment card, look at
 * the receipt that came back, and give Pro once the money has arrived.
 */
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { AlertTriangle, ChevronRight, Copy, FileText, Loader2, Send, Settings2, X } from "lucide-react";
import { periodLength } from "@influnet/core";
import { apiFetch } from "@/lib/api-client";
import { Badge, Button, Input, SectionCard, dateTime, rupees } from "@/components/dashboard/admin/kit";
import { ImageLightbox } from "@/components/ui/image-lightbox";

interface ProRequest {
  id: string;
  user_id: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  months: number;
  note: string | null;
  status: string;
  step: "none" | "pay" | "checking" | "done" | "closed";
  created_at: string;
  is_test_user: boolean;
  amount_paise: number | null;
  payment_sent_at: string | null;
  payment_message: string | null;
  pay_path: string | null;
  paid_method: string | null;
  paid_reference: string | null;
  receipt_at: string | null;
  receipt_url: string | null;
  receipt_is_pdf: boolean;
  receipt_problem: string | null;
  /** Set when this request is at the special price (migration 280). */
  offer_paise: number | null;
}
interface Offer { price_paise: number; period_days: number }
interface Details { upi_id: string | null; payee_name: string | null; bank_details: string | null }

const METHOD: Record<string, string> = { upi: "UPI", bank_transfer: "Bank transfer", cash: "Cash", other: "Other" };
export const FIELD = "h-10 w-full rounded-xl border border-hairline-strong bg-surface-card px-3 text-sm text-content focus:border-brand focus:outline-none focus:ring-2 focus:ring-[var(--brand-ring)]";
const monthsText = (n: number) => (n === 12 ? "1 year" : `${n} month${n === 1 ? "" : "s"}`);
const who = (r: ProRequest) => r.name || r.email || "this creator";

function stateOf(r: ProRequest): { label: string; variant: "warning" | "info" | "neutral" | "danger" } {
  if (r.step === "checking") return { label: "Receipt to check", variant: "warning" };
  if (r.receipt_problem) return { label: "Sent back", variant: "danger" };
  if (r.step === "pay") return { label: "Waiting for payment", variant: "info" };
  return { label: r.status === "contacted" ? "Contacted" : "New", variant: "neutral" };
}

export function ProRequests({ onApproved }: { onApproved: () => void }) {
  const [rows, setRows] = useState<ProRequest[] | null>(null);
  const [price, setPrice] = useState<number | null>(null);
  const [offer, setOffer] = useState<Offer | null>(null);
  const [details, setDetails] = useState<{ details: Details; can_edit: boolean } | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [err, setErr] = useState("");
  const [note, setNote] = useState("");

  const load = useCallback(async () => {
    const r = await apiFetch<{ requests: ProRequest[]; price_paise: number | null; offer: Offer | null }>("/api/admin/subscriptions/requests?status=open");
    if (r.ok && r.data) {
      setRows(r.data.requests);
      setPrice(typeof r.data.price_paise === "number" ? r.data.price_paise : null);
      setOffer(r.data.offer);
      setErr("");
    } else setErr(r.error || "Could not load requests");
  }, []);
  const loadDetails = useCallback(async () => {
    const r = await apiFetch<{ details: Details; can_edit: boolean }>("/api/admin/subscriptions/payment-details");
    if (r.ok && r.data) setDetails(r.data);
  }, []);
  useEffect(() => {
    void load();
    void loadDetails();
    // Receipts arrive while this tab sits in the background.
    const again = () => void load();
    window.addEventListener("focus", again);
    return () => window.removeEventListener("focus", again);
  }, [load, loadDetails]);

  // Receipts first: those people have already paid.
  const sorted = rows && [...rows].sort((a, b) => Number(b.step === "checking") - Number(a.step === "checking"));
  const open = rows?.find((r) => r.id === openId) ?? null;
  const missing = !!details && !details.details.upi_id && !details.details.bank_details;

  return (
    <SectionCard
      eyebrow="Manual payment"
      title={`Subscription requests${rows ? ` (${rows.length})` : ""}`}
      action={details && <Button variant="surface" size="lg" onClick={() => setEditing(true)}><Settings2 /> Payment details</Button>}
    >
      {err && <p role="alert" className="mb-2 text-sm font-semibold text-danger">{err}</p>}
      {note && <p role="status" className="mb-3 text-sm font-semibold text-brand-strong">{note}</p>}
      {missing && (
        <div className="mb-3 flex items-start gap-2.5 rounded-xl bg-warn-soft px-4 py-3 text-sm text-content">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warn" />
          <p>
            Add the UPI ID or bank account customers should pay into. Payment cards cannot be sent until then.
            {!details.can_edit && " Only a super admin can add it."}
          </p>
        </div>
      )}
      {!sorted ? (
        !err && <p className="text-sm text-content-muted">Loading…</p>
      ) : sorted.length === 0 ? (
        <p className="text-sm text-content-muted">No open requests. Creators ask from the Plan screen in the app or on the website.</p>
      ) : (
        <ul className="-mx-2 divide-y divide-hairline">
          {sorted.map((r) => {
            const s = stateOf(r);
            return (
              <li key={r.id}>
                <button type="button" onClick={() => { setNote(""); setOpenId(r.id); }} className="flex w-full items-center gap-3 rounded-lg px-2 py-3 text-left transition-colors hover:bg-surface-muted">
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-content">{r.name || r.email || "Unnamed"}</span>
                      <Badge size="sm" variant={s.variant}>{s.label}</Badge>
                      {r.is_test_user && <Badge size="sm" variant="warning">Test</Badge>}
                    </span>
                    <span className="mt-0.5 block text-xs text-content-muted">
                      {r.phone || r.email || "—"} · {monthsText(r.months)}{r.offer_paise !== null && ", offer"}
                      {typeof r.amount_paise === "number" && ` · ${rupees(r.amount_paise)}`} · asked {dateTime(r.created_at)}
                    </span>
                    {r.note && <span className="mt-1 block text-xs text-content-soft">&ldquo;{r.note}&rdquo;</span>}
                  </span>
                  <ChevronRight className="size-4 shrink-0 text-content-muted" />
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {open && (
        <RequestDialog
          key={`${open.id}:${open.step}`}
          request={open}
          price={price}
          offer={offer}
          canSend={!missing}
          onClose={() => setOpenId(null)}
          onChanged={async (message, close) => {
            setNote(message);
            if (close) setOpenId(null);
            await load();
            if (close) onApproved();
          }}
        />
      )}
      {editing && details && (
        <DetailsDialog current={details.details} canEdit={details.can_edit} onClose={() => setEditing(false)} onSaved={async () => {
          setEditing(false);
          setNote("Payment details saved. Every payment page uses them from now on.");
          await loadDetails();
        }} />
      )}
    </SectionCard>
  );
}

export function Dialog({ title, busy, onClose, children }: { title: ReactNode; busy: boolean; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape" && !busy) onClose(); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [busy, onClose]);
  return (
    <div
      className="fixed inset-0 z-[100] flex items-end justify-center bg-content/35 sm:items-center sm:p-4"
      onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}
    >
      <div role="dialog" aria-modal="true" aria-labelledby="pro-dialog-title" className="flex max-h-[92vh] w-full flex-col overflow-hidden rounded-t-3xl border border-hairline bg-surface-card shadow-[var(--shadow-pop)] sm:max-w-lg sm:rounded-3xl">
        <div className="flex items-start justify-between gap-3 border-b border-hairline px-5 py-4">
          <div id="pro-dialog-title" className="min-w-0 text-base font-semibold text-content">{title}</div>
          <button type="button" autoFocus onClick={onClose} disabled={busy} aria-label="Close" className="rounded-full p-1.5 text-content-muted hover:bg-surface-subtle hover:text-content disabled:opacity-40"><X className="size-4.5" /></button>
        </div>
        <div className="flex flex-col gap-5 overflow-y-auto px-5 py-5">{children}</div>
      </div>
    </div>
  );
}

export function Labeled({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return <label className={`flex flex-col gap-1.5 text-xs font-semibold text-content-soft ${className ?? ""}`}>{label}{children}</label>;
}

function RequestDialog({ request: r, price, offer, canSend, onClose, onChanged }: {
  request: ProRequest;
  price: number | null;
  offer: Offer | null;
  canSend: boolean;
  onClose: () => void;
  onChanged: (message: string, close: boolean) => Promise<void>;
}) {
  const known = typeof r.amount_paise === "number" ? r.amount_paise : null;
  const hasOffer = r.offer_paise !== null;
  const [onOffer, setOnOffer] = useState(hasOffer);
  const [months, setMonths] = useState(r.months);
  const [amount, setAmount] = useState(() => String((known ?? r.offer_paise ?? (price ?? 0) * r.months) / 100 || ""));
  const [message, setMessage] = useState(r.payment_message ?? "");
  const [method, setMethod] = useState(r.paid_method ?? "upi");
  const [reference, setReference] = useState(r.paid_reference ?? "");
  const [reason, setReason] = useState("");
  const [sendingBack, setSendingBack] = useState(false);
  const [zoom, setZoom] = useState<number | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState("");
  const [copied, setCopied] = useState(false);

  const checking = r.step === "checking";
  const paise = Math.round(Number(amount) * 100);
  const amountOk = Number.isFinite(paise) && paise >= 100;
  const link = r.pay_path ? `${window.location.origin}${r.pay_path}` : null;
  // Indian numbers are often typed without the country code WhatsApp needs.
  const digits = (r.phone ?? "").replace(/\D/g, "").replace(/^0+/, "");
  const whatsapp = link && digits.length >= 10 && !(r.phone ?? "").includes("•")
    ? `https://wa.me/${digits.length === 10 ? `91${digits}` : digits}?text=${encodeURIComponent(`Hi ${r.name?.split(" ")[0] ?? ""}, here is your Influnet Pro payment link: ${link}`)}`
    : null;

  async function act(action: string, body: Record<string, unknown>, done: string, close = false) {
    setBusy(action);
    setErr("");
    const res = await apiFetch("/api/admin/subscriptions/requests", { method: "PATCH", body: JSON.stringify({ id: r.id, action, ...body }) });
    if (res.ok) await onChanged(done, close);
    else setErr(res.error || "Could not update the request");
    setBusy(null);
  }

  // Only said when it was changed here; otherwise they get what they asked for.
  const plan = onOffer !== hasOffer || (!onOffer && months !== r.months) ? (onOffer ? { offer: true } : { offer: false, months }) : {};
  const offerLength = hasOffer ? monthsText(r.months) : periodLength(offer?.period_days ?? 365);
  const approve = () => {
    if (!window.confirm(`Did ₹${Number(amount).toLocaleString("en-IN")} arrive in your account?\n\n${who(r)} gets Pro for ${onOffer ? offerLength : monthsText(months)}, and the payment is recorded.`)) return;
    void act("approve", { amount_paise: paise, method, reference: reference.trim() || undefined, ...plan }, `${who(r)} is on Pro. We told them.`, true);
  };
  const decline = () => {
    if (!window.confirm(checking ? `${who(r)} sent a receipt. Decline anyway? If money arrived, you will need to return it yourself.` : `Decline ${who(r)}'s request?`)) return;
    void act("decline", {}, "Request declined.", true);
  };

  const paidFields = (
    <div className="grid gap-3 sm:grid-cols-2">
      <Labeled label="Amount received (₹)"><Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></Labeled>
      <Labeled label="Paid by">
        <select value={method} onChange={(e) => setMethod(e.target.value)} className={FIELD}>
          {Object.entries(METHOD).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
        </select>
      </Labeled>
      <Labeled label="Payment ID or UTR" className="sm:col-span-2"><Input value={reference} maxLength={100} onChange={(e) => setReference(e.target.value)} /></Labeled>
    </div>
  );
  const give = (
    <Button variant="brand" size="xl" disabled={!!busy || !amountOk} onClick={approve}>
      {busy === "approve" && <Loader2 className="animate-spin" />} Money received, give Pro
    </Button>
  );

  return (
    <Dialog
      busy={!!busy}
      onClose={onClose}
      title={<>
        <a href={`/dashboard/admin/users/${r.user_id}`} className="hover:underline">{r.name || r.email || "Unnamed"}</a>
        <p className="mt-0.5 text-xs font-normal text-content-muted">{[r.phone, r.email].filter(Boolean).join(" · ")}</p>
      </>}
    >
      {r.note && <p className="text-sm text-content-soft">&ldquo;{r.note}&rdquo;</p>}

      {checking ? (
        <>
          <div className="flex flex-col gap-2">
            <p className="text-sm text-content-soft">
              Says they paid <b className="font-semibold text-content">{known === null ? "" : rupees(known)}</b> by {METHOD[r.paid_method ?? ""] ?? "another way"} for {monthsText(r.months)}. Sent {dateTime(r.receipt_at)}. Check your own account before giving Pro.
            </p>
            {r.receipt_url && (r.receipt_is_pdf ? (
              <a href={r.receipt_url} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 rounded-xl border border-hairline px-4 py-3 text-sm font-semibold text-brand hover:bg-surface-muted"><FileText className="size-4" /> Open the receipt (PDF)</a>
            ) : (
              <button type="button" onClick={() => setZoom(0)} aria-label="View the receipt full size" className="overflow-hidden rounded-xl border border-hairline bg-surface-muted">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={r.receipt_url} alt="Receipt" className="mx-auto max-h-72 object-contain" />
              </button>
            ))}
            {!r.receipt_url && <p className="rounded-xl bg-surface-muted px-4 py-3 text-sm text-content-soft">No receipt picture to show. Check the payment ID below against your account.</p>}
          </div>
          {paidFields}
          {sendingBack ? (
            <div className="flex flex-col gap-3 rounded-xl bg-surface-muted p-4">
              <Labeled label="What is wrong? They will read this.">
                <Input autoFocus value={reason} maxLength={300} placeholder="For example: the screenshot is cut off" onChange={(e) => setReason(e.target.value)} />
              </Labeled>
              <div className="flex justify-end gap-2">
                <Button variant="ghost" size="lg" disabled={!!busy} onClick={() => setSendingBack(false)}>Cancel</Button>
                <Button size="lg" disabled={!!busy || !reason.trim()} onClick={() => void act("ask_again", { note: reason }, "Sent back. They can pay or upload again.")}>Send back</Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-end gap-2">
              <Button variant="surface" size="xl" disabled={!!busy} onClick={() => setSendingBack(true)}>Something is wrong</Button>
              {give}
            </div>
          )}
        </>
      ) : (
        <>
          {r.receipt_problem && <p className="rounded-xl bg-danger-soft px-4 py-3 text-sm text-danger">You sent the last receipt back: {r.receipt_problem}</p>}
          <div className="flex flex-col gap-3">
            <div className="grid grid-cols-2 gap-3">
              <Labeled label="Pro for">
                <select value={onOffer ? "offer" : months} className={FIELD} onChange={(e) => {
                  setOnOffer(e.target.value === "offer");
                  if (e.target.value === "offer") {
                    const paise = r.offer_paise ?? offer?.price_paise;
                    if (typeof paise === "number") setAmount(String(paise / 100));
                    return;
                  }
                  const next = Number(e.target.value);
                  setMonths(next);
                  if (price) setAmount(String((price * next) / 100));
                }}>
                  {(hasOffer || offer) && <option value="offer">{offerLength}, special offer</option>}
                  {[...new Set([1, 3, 6, 12, r.months])].sort((a, b) => a - b).map((m) => <option key={m} value={m}>{monthsText(m)}</option>)}
                </select>
              </Labeled>
              <Labeled label="Amount with GST (₹)"><Input inputMode="decimal" value={amount} disabled={onOffer} onChange={(e) => setAmount(e.target.value)} /></Labeled>
            </div>
            <Labeled label="Message (optional)">
              <textarea value={message} maxLength={300} rows={2} placeholder="Shown on their payment card" onChange={(e) => setMessage(e.target.value)} className={`${FIELD} h-auto py-2 font-normal`} />
            </Labeled>
            <Button variant="brand" size="xl" disabled={!!busy || !amountOk || !canSend}
              onClick={() => void act("send_card", { amount_paise: paise, ...(onOffer ? {} : { months }), offer: onOffer, message: message.trim() || undefined }, `Payment card sent to ${who(r)}.`)}>
              {busy === "send_card" ? <Loader2 className="animate-spin" /> : <Send />} {r.step === "pay" ? "Send the card again" : "Send payment card"}
            </Button>
            <p className="text-xs text-content-muted">
              {canSend
                ? "They get a card in the app, a notification and an email, with a QR code, a UPI button and a place to add the receipt."
                : "Add your payment details first."}
            </p>
          </div>

          {link && (
            <div className="flex flex-wrap items-center gap-2 rounded-xl bg-surface-muted px-4 py-3">
              <p className="min-w-0 flex-1 text-xs text-content-soft">Card sent {dateTime(r.payment_sent_at)}. You can also share the link yourself.</p>
              <Button variant="surface" size="lg" onClick={async () => {
                try { await navigator.clipboard.writeText(link); setCopied(true); } catch { setErr("Could not copy the link"); }
              }}><Copy /> {copied ? "Copied" : "Copy link"}</Button>
              {whatsapp && <a href={whatsapp} target="_blank" rel="noopener noreferrer" className="inline-flex h-9 items-center rounded-lg border border-hairline-strong bg-surface-card px-2.5 text-sm font-medium text-content hover:bg-surface-muted">WhatsApp</a>}
            </div>
          )}

          <details className="border-t border-hairline pt-4">
            <summary className="cursor-pointer text-sm font-semibold text-content-soft hover:text-content">They already paid me another way</summary>
            <div className="mt-4 flex flex-col gap-3">{paidFields}<div className="flex justify-end">{give}</div></div>
          </details>
        </>
      )}

      {err && <p role="alert" className="text-sm font-semibold text-danger">{err}</p>}
      <div className="flex gap-2 border-t border-hairline pt-4">
        {r.status === "pending" && <Button variant="ghost" size="lg" disabled={!!busy} onClick={() => void act("contacted", {}, "Marked as contacted.")}>Mark contacted</Button>}
        <Button variant="ghost" size="lg" className="ml-auto text-danger" disabled={!!busy} onClick={decline}>Decline</Button>
      </div>
      {r.receipt_url && <ImageLightbox images={[r.receipt_url]} index={zoom} onClose={() => setZoom(null)} onIndexChange={setZoom} />}
    </Dialog>
  );
}

function DetailsDialog({ current, canEdit, onClose, onSaved }: { current: Details; canEdit: boolean; onClose: () => void; onSaved: () => Promise<void> }) {
  const [upi, setUpi] = useState(current.upi_id ?? "");
  const [name, setName] = useState(current.payee_name ?? "");
  const [bank, setBank] = useState(current.bank_details ?? "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function save() {
    setBusy(true);
    setErr("");
    const r = await apiFetch("/api/admin/subscriptions/payment-details", {
      method: "PUT", body: JSON.stringify({ upi_id: upi.trim(), payee_name: name.trim(), bank_details: bank.trim() }),
    });
    if (r.ok) await onSaved();
    else setErr(r.error || "Could not save");
    setBusy(false);
  }

  return (
    <Dialog title="Payment details" busy={busy} onClose={onClose}>
      <p className="text-sm text-content-soft">
        Customers pay for Pro into this account. The QR code is made from the UPI ID.
        {!canEdit && " Only a super admin can change it."}
      </p>
      <fieldset disabled={!canEdit || busy} className="flex flex-col gap-3">
        <Labeled label="UPI ID"><Input value={upi} maxLength={120} placeholder="name@bank" autoCapitalize="none" onChange={(e) => setUpi(e.target.value)} /></Labeled>
        <Labeled label="Name on the UPI account"><Input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} /></Labeled>
        <Labeled label="Bank transfer (optional)">
          <textarea value={bank} maxLength={600} rows={4} placeholder={"Account name\nAccount number\nIFSC code"} onChange={(e) => setBank(e.target.value)} className={`${FIELD} h-auto py-2 font-normal`} />
        </Labeled>
      </fieldset>
      {err && <p role="alert" className="text-sm font-semibold text-danger">{err}</p>}
      {canEdit && <Button variant="brand" size="xl" disabled={busy} onClick={() => void save()}>{busy && <Loader2 className="animate-spin" />} Save</Button>}
    </Dialog>
  );
}
