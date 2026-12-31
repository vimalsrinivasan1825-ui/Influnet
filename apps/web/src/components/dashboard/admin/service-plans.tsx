"use client";

/**
 * Price, renewal date and plan limits per service, for the morning service
 * summary (migration 257). Nothing is filled in for the owner.
 */

import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { SectionCard } from "@/components/ui/section-card";

interface Plan {
  key: string;
  name: string;
  price: number | null;
  currency: "USD" | "INR" | null;
  cycle: "monthly" | "yearly" | null;
  renews_on: string | null;
  monthly_limit: number | null;
  daily_limit: number | null;
  low_mark: number | null;
  storage_limit_mb: number | null;
}

const FIELDS = [
  { id: "price", label: "Price", type: "number" },
  { id: "currency", label: "Currency", options: ["USD", "INR"] },
  { id: "cycle", label: "Paid", options: ["monthly", "yearly"] },
  { id: "renews_on", label: "A renewal date", type: "date" },
  { id: "monthly_limit", label: "Monthly limit", type: "number" },
  { id: "daily_limit", label: "Daily limit", type: "number" },
  { id: "low_mark", label: "Warn below", type: "number" },
  { id: "storage_limit_mb", label: "Space limit (MB)", type: "number" },
] as const;

const INPUT = "w-full rounded-lg border border-hairline bg-surface px-2 py-1 text-xs text-content";

export function ServicePlans() {
  const [plans, setPlans] = useState<Plan[] | null>(null);
  const [available, setAvailable] = useState(true);
  const [open, setOpen] = useState<string | null>(null);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await apiFetch<{ available: boolean; plans: Plan[] }>("/api/admin/health/services");
    if (res.ok && res.data) {
      setPlans(res.data.plans);
      setAvailable(res.data.available);
      setError("");
    } else {
      setError(res.error || "Could not read the service plans");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const edit = (plan: Plan) => {
    setOpen(open === plan.key ? null : plan.key);
    setDraft(Object.fromEntries(FIELDS.map((f) => [f.id, String(plan[f.id] ?? "")])));
  };

  const save = async (key: string) => {
    setBusy(true);
    const body = Object.fromEntries(
      FIELDS.map((f) => {
        const v = draft[f.id]?.trim() ?? "";
        return [f.id, v === "" ? null : "type" in f && f.type === "number" ? Number(v) : v];
      }),
    );
    const res = await apiFetch("/api/admin/health/services", { method: "PATCH", body: JSON.stringify({ key, ...body }) });
    if (res.ok) {
      setOpen(null);
      await load();
    } else {
      setError(res.error || "That did not save");
    }
    setBusy(false);
  };

  return (
    <SectionCard eyebrow="Used by the morning summary in Teams" title="Service plans">
      {error && <p className="mb-3 text-sm font-semibold text-danger">{error}</p>}
      {!plans ? (
        !error && <p className="text-sm text-content-muted">Loading…</p>
      ) : !available ? (
        <p className="text-sm text-content-muted">Migration 257 is not applied here yet.</p>
      ) : (
        <div className="flex flex-col gap-2">
          {plans.map((p) => (
            <div key={p.key} className="rounded-xl border border-hairline px-3 py-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-semibold text-content">{p.name}</span>
                <span className="flex items-center gap-2 text-xs text-content-muted">
                  {[p.price !== null && `${p.currency} ${p.price}`, p.renews_on && `renews from ${p.renews_on}`].filter(Boolean).join(" · ") || "nothing entered"}
                  <Button size="sm" variant="surface" onClick={() => edit(p)}>
                    {open === p.key ? "Close" : "Edit"}
                  </Button>
                </span>
              </div>
              {open === p.key && (
                <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {FIELDS.map((f) => (
                    <label key={f.id} className="flex flex-col gap-1 text-xs text-content-soft">
                      {f.label}
                      {"options" in f ? (
                        <select className={INPUT} value={draft[f.id] ?? ""} onChange={(e) => setDraft({ ...draft, [f.id]: e.target.value })}>
                          <option value="">—</option>
                          {f.options.map((o) => (
                            <option key={o} value={o}>
                              {o}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input className={INPUT} type={f.type} value={draft[f.id] ?? ""} onChange={(e) => setDraft({ ...draft, [f.id]: e.target.value })} />
                      )}
                    </label>
                  ))}
                  <Button size="sm" onClick={() => void save(p.key)} disabled={busy}>
                    Save
                  </Button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </SectionCard>
  );
}
