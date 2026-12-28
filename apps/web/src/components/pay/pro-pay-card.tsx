"use client";

/**
 * Pay for Pro by UPI or bank transfer, then send the receipt (migration 236).
 * Used on /pay/<token> (opened from the app, an email or WhatsApp) and on the
 * dashboard's Plan & billing page. Sending a receipt never gives Pro by itself:
 * the team checks the money arrived first.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2, Clock, Copy, FileText, Loader2, Paperclip, Smartphone, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

interface Payment {
  step: "none" | "pay" | "checking" | "done" | "closed";
  name: string | null;
  months: number;
  amount_paise: number | null;
  message: string | null;
  problem: string | null;
  upi: { id: string; name: string; link: string; qr: string } | null;
  bank_details: string | null;
}
type Method = "upi" | "bank_transfer";

const TYPES = ["image/jpeg", "image/png", "image/webp", "application/pdf"];
const MAX_BYTES = 10 * 1024 * 1024;
const CHECK_EVERY_MS = 30_000;

async function call<T>(url: string, body?: unknown): Promise<{ data: T | null; error: string | null }> {
  try {
    const res = await fetch(url, body
      ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
      : { cache: "no-store" });
    const data = await res.json().catch(() => null);
    return res.ok ? { data, error: null } : { data: null, error: data?.error || "Something went wrong. Please try again." };
  } catch {
    return { data: null, error: "No connection. Check your internet and try again." };
  }
}

export function ProPayCard({ payPath, onStep }: { payPath: string; onStep?: (step: Payment["step"]) => void }) {
  const api = `/api${payPath}`;
  const [pay, setPay] = useState<Payment | null>(null);
  const [loadError, setLoadError] = useState("");
  const [method, setMethod] = useState<Method>("upi");
  const [file, setFile] = useState<File | null>(null);
  const [reference, setReference] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const tell = useRef(onStep);
  useEffect(() => { tell.current = onStep; }, [onStep]);

  const load = useCallback(async () => {
    const r = await call<Payment>(api);
    if (r.data) {
      setPay(r.data);
      setLoadError("");
      tell.current?.(r.data.step);
    } else setLoadError(r.error!);
  }, [api]);

  useEffect(() => { void load(); }, [load]);

  // The team answers while this is open: show it without a refresh.
  const step = pay?.step;
  useEffect(() => {
    if (step !== "checking") return;
    const timer = setInterval(() => void load(), CHECK_EVERY_MS);
    return () => clearInterval(timer);
  }, [step, load]);

  function pick(f: File | undefined) {
    if (!f) return;
    if (!TYPES.includes(f.type)) return setError("Choose a JPG, PNG, WebP or PDF file.");
    if (f.size > MAX_BYTES) return setError("That file is over 10 MB. Choose a smaller one.");
    setError("");
    setFile(f);
  }

  async function copy(what: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(what);
      setTimeout(() => setCopied(""), 2000);
    } catch {
      setError("Could not copy. Press and hold the text to copy it.");
    }
  }

  async function submit() {
    if (!file && !reference.trim()) return setError("Add the receipt, or type the payment ID.");
    setBusy(true);
    setError("");
    const problem = await (async () => {
      let receipt_path: string | undefined;
      if (file) {
        const sign = await call<{ path: string; upload_url: string }>(`${api}/receipt`, { content_type: file.type });
        if (!sign.data) return sign.error;
        const put = await fetch(sign.data.upload_url, { method: "PUT", headers: { "content-type": file.type }, body: file }).catch(() => null);
        if (!put?.ok) return "The receipt did not upload. Please try again.";
        receipt_path = sign.data.path;
      }
      return (await call(api, { method: both ? method : pay?.upi ? "upi" : "bank_transfer", reference: reference.trim() || undefined, receipt_path })).error;
    })();
    if (problem) setError(problem);
    else {
      setFile(null);
      setReference("");
      await load();
    }
    setBusy(false);
  }

  if (loadError && !pay) {
    return (
      <div className="py-6 text-center">
        <p className="text-sm text-content-soft">{loadError}</p>
        <Button variant="surface" size="lg" className="mt-4" onClick={() => void load()}>Try again</Button>
      </div>
    );
  }
  if (!pay) return <div className="flex justify-center py-12"><Loader2 className="size-5 animate-spin text-content-muted" aria-label="Loading" /></div>;

  const amount = `₹${((pay.amount_paise ?? 0) / 100).toLocaleString("en-IN")}`;
  const length = pay.months === 12 ? "1 year" : `${pay.months} month${pay.months === 1 ? "" : "s"}`;
  const both = !!pay.upi && !!pay.bank_details;

  if (pay.step !== "pay") {
    const done = pay.step === "done";
    const checking = pay.step === "checking";
    return (
      <div className="py-4 text-center" role="status">
        <span className={`mx-auto flex size-14 items-center justify-center rounded-full ${done ? "bg-ok-soft text-ok" : "bg-surface-muted text-content-soft"}`}>
          {done ? <CheckCircle2 className="size-7" /> : checking ? <Clock className="size-7" /> : <X className="size-7" />}
        </span>
        <h2 className="mt-4 text-xl font-semibold tracking-tight text-content">
          {done ? "You are on Influnet Pro" : checking ? "Receipt received" : "This request is closed"}
        </h2>
        <p className="mx-auto mt-1.5 max-w-xs text-sm leading-relaxed text-content-soft">
          {done
            ? "Your payment is confirmed. Open the Influnet app to use everything in Pro."
            : checking
              ? `We are checking your ${amount} payment. Pro switches on as soon as it is confirmed, and we will notify you.`
              : "If you have already paid, contact the Influnet team from Help & support in the app."}
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <div>
        <p className="text-sm text-content-soft">{pay.name ? `Hi ${pay.name}, your` : "Your"} Influnet Pro for {length}</p>
        <p className="mt-0.5 text-4xl font-bold tracking-tight tabular-nums text-content">{amount}</p>
        {pay.message && <p className="mt-2 text-sm leading-relaxed text-content-soft">{pay.message}</p>}
      </div>

      {pay.problem && (
        <div role="alert" className="rounded-xl bg-danger-soft px-4 py-3 text-sm text-danger">
          <p className="font-semibold">We could not confirm your last receipt</p>
          <p className="mt-0.5">{pay.problem}</p>
        </div>
      )}

      {!pay.upi && !pay.bank_details && (
        <p className="rounded-xl bg-surface-muted px-4 py-3 text-sm text-content-soft">Payment details are being updated. Please check again in a little while.</p>
      )}

      {pay.upi && (
        <section className="flex flex-col gap-3">
          {/* A phone cannot scan its own screen, so there the app button leads. */}
          <a href={pay.upi.link} className="flex h-12 items-center justify-center gap-2 rounded-xl bg-brand text-[0.9375rem] font-semibold text-white transition-colors hover:bg-brand-strong md:hidden">
            <Smartphone className="size-4.5" /> Pay {amount} with a UPI app
          </a>
          <div className="flex flex-col items-center gap-2 rounded-2xl border border-hairline p-4">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={pay.upi.qr} alt={`QR code to pay ${amount} to ${pay.upi.name}`} className="w-full max-w-52 rounded-lg bg-white" />
            <p className="text-center text-xs text-content-muted">
              <span className="hidden md:inline">Scan with any UPI app.</span>
              <span className="md:hidden">Or scan this from another phone.</span> Paying {pay.upi.name}
            </p>
          </div>
          <CopyRow label="UPI ID" value={pay.upi.id} copied={copied === "upi"} onCopy={() => void copy("upi", pay.upi!.id)} />
        </section>
      )}
      {pay.bank_details && (
        <CopyRow label="Bank transfer" value={pay.bank_details} copied={copied === "bank"} onCopy={() => void copy("bank", pay.bank_details!)} />
      )}

      {(pay.upi || pay.bank_details) && (
        <section className="flex flex-col gap-3 border-t border-hairline pt-5">
          <h2 className="text-base font-semibold text-content">Paid? Send us the receipt</h2>
          {both && (
            <div className="grid grid-cols-2 gap-1 rounded-xl bg-surface-muted p-1" role="group" aria-label="How you paid">
              {([["upi", "UPI"], ["bank_transfer", "Bank transfer"]] as const).map(([k, label]) => (
                <button key={k} type="button" aria-pressed={method === k} onClick={() => setMethod(k)}
                  className={`h-10 rounded-lg text-sm font-medium transition-colors ${method === k ? "bg-surface-card text-content shadow-[var(--shadow-card)]" : "text-content-soft"}`}>
                  {label}
                </button>
              ))}
            </div>
          )}
          <input ref={input} type="file" accept={TYPES.join(",")} className="hidden" aria-label="Receipt"
            onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} />
          {file ? (
            <div className="flex items-center gap-3 rounded-xl border border-hairline-strong px-3.5 py-2.5">
              <FileText className="size-4.5 shrink-0 text-content-soft" />
              <span className="min-w-0 flex-1 truncate text-sm text-content">{file.name}</span>
              <button type="button" onClick={() => setFile(null)} disabled={busy} aria-label="Remove receipt" className="flex size-8 items-center justify-center rounded-lg text-content-muted hover:text-content"><X className="size-4" /></button>
            </div>
          ) : (
            <button type="button" onClick={() => input.current?.click()} className="flex h-12 items-center justify-center gap-2 rounded-xl border border-dashed border-hairline-strong text-sm font-medium text-content-soft transition-colors hover:border-content-muted hover:text-content">
              <Paperclip className="size-4" /> Add a screenshot or PDF
            </button>
          )}
          <label className="flex flex-col gap-1.5 text-xs font-medium text-content-soft">
            Payment ID or UTR number (optional with a receipt)
            <Input value={reference} maxLength={100} onChange={(e) => setReference(e.target.value)} className="h-11 text-base sm:text-sm" />
          </label>
          {error && <p role="alert" className="text-sm font-medium text-danger">{error}</p>}
          <button type="button" onClick={() => void submit()} disabled={busy} className="flex h-12 items-center justify-center gap-2 rounded-xl bg-content text-[0.9375rem] font-semibold text-surface-card transition-opacity hover:opacity-90 disabled:opacity-60">
            {busy && <Loader2 className="size-4 animate-spin" />} {busy ? "Sending…" : "I have paid"}
          </button>
        </section>
      )}
    </div>
  );
}

function CopyRow({ label, value, copied, onCopy }: { label: string; value: string; copied: boolean; onCopy: () => void }) {
  return (
    <div className="flex items-start gap-3 rounded-xl bg-surface-muted px-4 py-3">
      <div className="min-w-0 flex-1">
        <p className="text-xs text-content-muted">{label}</p>
        <p className="mt-0.5 whitespace-pre-line break-words text-sm font-medium text-content">{value}</p>
      </div>
      <button type="button" onClick={onCopy} aria-label={`Copy ${label}`} className="flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-2 text-xs font-semibold text-content-soft hover:text-content">
        <Copy className="size-3.5" /> {copied ? "Copied" : "Copy"}
      </button>
    </div>
  );
}
