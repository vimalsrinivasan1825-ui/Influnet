"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Loader2, PhoneCall } from "lucide-react";
import { formatPrice, periodLength, type Entitlements } from "@influnet/core";
import { apiFetch } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ProPayCard } from "@/components/pay/pro-pay-card";

interface SubRequest {
  id: string;
  months: number;
  status: "pending" | "contacted" | "approved" | "declined" | "cancelled";
  created_at: string;
  /** Set once the team has sent a payment card (migration 236). */
  payment: { step: string; pay_path: string } | null;
}

/**
 * "Pay the team directly" (migration 212). The creator asks; the team calls
 * them, takes the money, and switches Pro on from the console. Shown under the
 * upgrade card for anyone on Free.
 */
export function SubscriptionRequestCard({ offer, onPaid }: { /** The special price, while it is open to them. */ offer?: Entitlements['offer']; onPaid?: () => void }) {
  const [request, setRequest] = useState<SubRequest | null | undefined>(undefined);
  const [months, setMonths] = useState(1);
  const [phone, setPhone] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  async function load() {
    const r = await apiFetch<{ request: SubRequest | null }>("/api/billing/requests");
    setRequest(r.ok && r.data ? r.data.request : null);
  }
  useEffect(() => {
    void load();
  }, []);

  async function send() {
    setBusy(true);
    const r = await apiFetch("/api/billing/requests", {
      method: "POST",
      body: JSON.stringify({ ...(offer ? { offer: true } : { months }), contactPhone: phone.trim() || undefined, note: note.trim() || undefined }),
    });
    setBusy(false);
    if (!r.ok) {
      toast.error(r.error || "Could not send your request.");
      if (r.status === 409) onPaid?.();
      return;
    }
    toast.success("Request sent. The team will reach out to you.");
    await load();
  }

  async function withdraw() {
    setBusy(true);
    const r = await apiFetch("/api/billing/requests", { method: "DELETE" });
    setBusy(false);
    if (!r.ok) {
      toast.error(r.error || "Could not withdraw your request.");
      return;
    }
    await load();
  }

  if (request === undefined) return null;
  const open = request && (request.status === "pending" || request.status === "contacted");

  if (open && request.payment) {
    return (
      <Card className="max-w-md p-5 sm:p-6">
        <ProPayCard payPath={request.payment.pay_path} onStep={(step) => { if (step === "done") onPaid?.(); }} />
      </Card>
    );
  }

  return (
    <Card className="max-w-xl p-5">
      <div className="flex items-center gap-2">
        <PhoneCall className="size-4 text-content-muted" aria-hidden />
        <h3 className="text-base font-semibold">Prefer to pay us directly?</h3>
      </div>
      {open ? (
        <>
          <p className="mt-2 text-sm text-content-soft">
            {request.status === "contacted"
              ? "The team has been in touch about your request. Pro switches on as soon as your payment is confirmed."
              : `Request sent on ${new Date(request.created_at).toLocaleDateString()} for ${request.months === 12 ? "1 year" : `${request.months} month${request.months === 1 ? "" : "s"}`}. The team will send your payment details here.`}
          </p>
          <Button variant="secondary" size="sm" className="mt-3" onClick={withdraw} disabled={busy}>
            Withdraw request
          </Button>
        </>
      ) : (
        <>
          <p className="mt-2 text-sm text-content-soft">
            Send a request and the team will send you a payment card. Pay by UPI or bank transfer, add your receipt, and Pro switches on once it is confirmed.
          </p>
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            <label className="flex flex-col gap-1 text-xs font-semibold text-content-soft">
              How long
              {offer ? (
                <span className="flex h-9 items-center text-sm font-normal text-content">{periodLength(offer.days)} for {formatPrice(offer.paise, offer.currency)}{offer.gstPaise ? ", GST included" : ""}</span>
              ) : <select
                value={months}
                onChange={(e) => setMonths(Number(e.target.value))}
                className="h-9 rounded-lg border border-hairline-strong bg-surface-card px-2 text-sm text-content"
              >
                {[1, 3, 6, 12].map((m) => (
                  <option key={m} value={m}>{m === 12 ? "1 year" : `${m} month${m === 1 ? "" : "s"}`}</option>
                ))}
              </select>}
            </label>
            <label className="flex flex-col gap-1 text-xs font-semibold text-content-soft">
              Phone (optional)
              <input
                value={phone}
                maxLength={40}
                onChange={(e) => setPhone(e.target.value)}
                className="h-9 rounded-lg border border-hairline-strong bg-surface-card px-3 text-sm text-content"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs font-semibold text-content-soft">
              Note (optional)
              <input
                value={note}
                maxLength={1000}
                onChange={(e) => setNote(e.target.value)}
                className="h-9 rounded-lg border border-hairline-strong bg-surface-card px-3 text-sm text-content"
              />
            </label>
          </div>
          <Button size="sm" className="mt-3" onClick={send} disabled={busy}>
            {busy && <Loader2 className="size-4 animate-spin" />}
            Request a subscription
          </Button>
          {request?.status === "declined" && (
            <p className="mt-2 text-xs text-content-muted">Your last request was closed. You can send a new one.</p>
          )}
        </>
      )}
    </Card>
  );
}
