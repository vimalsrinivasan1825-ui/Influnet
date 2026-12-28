"use client";

/** "Your Pro is ready": shown when the team has sent a payment card (migration 236). */
import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Crown } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { Button } from "@/components/ui/button";

interface Payment { step: string; amount_paise: number; message: string | null; problem: string | null; sent_at: string; pay_path: string }

const SEEN_KEY = "influnet:pro-card-seen";

export function ProPaymentPopup() {
  const router = useRouter();
  const onBilling = usePathname()?.startsWith("/dashboard/billing");
  const [pay, setPay] = useState<Payment | null>(null);

  useEffect(() => {
    let cancelled = false;
    void apiFetch<{ request: { payment: Payment | null } | null }>("/api/billing/requests").then((r) => {
      const p = r.data?.request?.payment;
      // Once per card per browser session: a reminder, not a wall.
      if (!cancelled && p?.step === "pay" && sessionStorage.getItem(SEEN_KEY) !== p.sent_at) setPay(p);
    });
    return () => { cancelled = true; };
  }, []);

  if (!pay || onBilling) return null;
  const close = (go: boolean) => {
    sessionStorage.setItem(SEEN_KEY, pay.sent_at);
    setPay(null);
    if (go) router.push(pay.pay_path);
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-content/35 p-4">
      <div role="dialog" aria-modal="true" aria-labelledby="pro-popup-title" className="w-full max-w-sm rounded-3xl border border-hairline bg-surface-card p-6 shadow-[var(--shadow-pop)]">
        <span className="flex size-11 items-center justify-center rounded-2xl bg-brand-soft text-brand"><Crown className="size-5" /></span>
        <h2 id="pro-popup-title" className="mt-4 text-lg font-semibold tracking-tight text-content">
          {pay.problem ? "Please check your Pro payment" : `Your Influnet Pro is ready: ₹${(pay.amount_paise / 100).toLocaleString("en-IN")}`}
        </h2>
        <p className="mt-1.5 text-sm leading-relaxed text-content-soft">
          {pay.problem || pay.message || "Pay by UPI or bank transfer, then add your receipt. We switch Pro on once it is confirmed."}
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="ghost" size="xl" onClick={() => close(false)}>Not now</Button>
          <Button variant="brand" size="xl" autoFocus onClick={() => close(true)}>{pay.problem ? "Fix it" : "Pay now"}</Button>
        </div>
      </div>
    </div>
  );
}
