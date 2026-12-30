"use client";

import { useState } from "react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/api-client";
import { useAdminAccess } from "@/lib/hooks/use-admin-tier";
import { ago, dateOnly, defaultRange, ErrorBanner, KpiRow, nf, useInsight, DataTable } from "@/components/dashboard/admin/kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SectionCard } from "@/components/ui/section-card";
import { Switch } from "@/components/ui/switch";

/**
 * Do verified creators still have their Influnet link on Instagram? Report only:
 * nothing here (or behind it) changes what a creator can see or do. Reading
 * needs approvals access; changing anything needs a super admin.
 */

const usd = (v: number | string | null | undefined) => (v == null ? "—" : `$${Number(v).toFixed(2)}`);

const SKIPS: Record<string, string> = {
  not_live: "This server is not live, so nothing paid runs here.",
  no_key: "No main Apify key on this server.",
  vendor_off: "Apify is switched off.",
  not_enough_history: "Waiting for a week of counted signup reads.",
  daily_cap: "Today's cap is used up.",
  credit_unreadable: "Apify did not say how much credit is left.",
  credit_kept_for_signups: "The credit left is being kept for signups.",
  start_failed: "Apify did not start the batch.",
};

const STATES: Record<string, string> = {
  missing_once: "Missing once",
  missing: "Missing, confirmed",
  would_pause: "Missing over a week",
  old_link: "Old link",
};

export function LinkChecks() {
  const [range] = useState(() => defaultRange(30));
  const { data, loading, error, reload } = useInsight<any>("instagram_links", range);
  const { access } = useAdminAccess();
  const isSuper = access?.tier === "super";
  const [cap, setCap] = useState("");
  const [saving, setSaving] = useState(false);

  const s = data?.settings;
  const c = data?.creators;
  const m = data?.money;

  async function save(change: Record<string, unknown>, question?: string) {
    if (question && !window.confirm(question)) return;
    setSaving(true);
    const res = await apiFetch("/api/admin/verifications/link-checks", { method: "PATCH", body: JSON.stringify(change) });
    setSaving(false);
    if (!res.ok) return void toast.error(res.error ?? "Could not save that");
    setCap("");
    reload();
    toast.success("Saved.");
  }

  if (error) return <ErrorBanner message={error} />;

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-content-soft">
        Report only. Creators are not told anything and nothing about their accounts changes. A lookup that
        fails or is unclear never counts as removed.
      </p>

      <KpiRow
        loading={loading}
        items={[
          { label: "Checked", value: c ? `${nf.format(c.checked)} of ${nf.format(c.tracked)}` : "—", hint: "Verified creators" },
          { label: "Link there", value: nf.format(c?.ok ?? 0), tone: "success" },
          { label: "Missing", value: nf.format((c?.missing_once ?? 0) + (c?.missing ?? 0) + (c?.would_pause ?? 0)), tone: "warning", hint: `${nf.format(c?.would_pause ?? 0)} for over a week` },
          { label: "Put it back", value: `${nf.format(c?.came_back ?? 0)} of ${nf.format(c?.ever_missing ?? 0)}`, hint: "Of those confirmed missing" },
        ]}
      />

      <div className="grid gap-4 lg:grid-cols-2">
        <SectionCard title="Checks and money">
          {s && (
            <div className="flex flex-col gap-3 text-sm text-content-soft">
              <div className="flex items-center justify-between gap-3">
                <span>Checks (free, on reads already paid for)</span>
                <Switch label="Link checks" checked={s.mode === "report"} disabled={!isSuper || saving}
                  onCheckedChange={(on) => save({ mode: on ? "report" : "off" })} />
              </div>
              <div className="flex items-center justify-between gap-3">
                <span>Paid checks</span>
                <Switch label="Paid link checks" checked={!!s.paid_on} disabled={!isSuper || saving || s.mode !== "report"}
                  onCheckedChange={(on) => save({ paid_on: on }, on ? `Start paid checks, up to ${usd(s.daily_cap_usd)} a day?` : undefined)} />
              </div>
              <div className="flex items-center justify-between gap-3">
                <span>Daily cap: {usd(s.daily_cap_usd)}</span>
                {isSuper && (
                  <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void save({ daily_cap_usd: Number(cap) }); }}>
                    <Input aria-label="New daily cap in dollars" type="number" min={0} max={5} step={0.05} placeholder="0.10"
                      className="w-24" value={cap} onChange={(e) => setCap(e.target.value)} />
                    <Button size="sm" variant="surface" disabled={saving || cap === ""}>Set</Button>
                  </form>
                )}
              </div>
              <p>Spent on checks: {usd(m?.recheck_today)} today, {usd(m?.recheck_month)} this month. Signups and refreshes: {usd(m?.app_7_days)} in the last 7 days.</p>
              {s.credit_at && <p>Apify credit left {usd(s.credit_left_usd)}, of which {usd(s.credit_kept_usd)} is kept for signups ({ago(s.credit_at)}).</p>}
              {s.last_skip_reason && s.paid_on && <p>Last batch did not run {ago(s.last_skip_at)}: {SKIPS[s.last_skip_reason] ?? s.last_skip_reason}</p>}
              {s.halted_at && (
                <div className="flex flex-wrap items-center gap-2 text-danger">
                  <span>Paid checks stopped {dateOnly(s.halted_at)}. {s.halted_reason}</span>
                  {isSuper && <Button size="sm" variant="surface" disabled={saving} onClick={() => save({ resume: true })}>Resume</Button>}
                </div>
              )}
              {!isSuper && <p>Only a super admin can change these.</p>}
            </div>
          )}
        </SectionCard>

        <SectionCard title="Answers in the last 30 days">
          <ul className="flex flex-col gap-1 text-sm">
            {(data?.answers ?? []).map((a: any) => (
              <li key={`${a.source}-${a.result}-${a.reason}`} className="flex justify-between gap-3 text-content-soft">
                <span>{a.result.replace(/_/g, " ")} · {a.reason.replace(/_/g, " ")} · {a.source === "batch" ? "paid" : "free"}</span>
                <span className="font-semibold tabular-nums text-content">{nf.format(a.n)}</span>
              </li>
            ))}
            {!loading && !data?.answers?.length && <li className="text-content-muted">Nothing checked yet.</li>}
          </ul>
        </SectionCard>
      </div>

      <DataTable
        loading={loading}
        rows={data?.people ?? []}
        empty="Nobody is missing their link."
        columns={[
          { key: "username", label: "Creator", render: (r: any) => `@${r.username ?? "—"}` },
          { key: "instagram_handle", label: "Instagram", render: (r: any) => r.instagram_handle },
          { key: "state", label: "State", render: (r: any) => STATES[r.state] ?? r.state },
          { key: "missing_since", label: "First missing", render: (r: any) => (r.missing_since ? dateOnly(r.missing_since) : "—") },
          { key: "last_checked_at", label: "Last check", render: (r: any) => ago(r.last_checked_at) },
          { key: "paid_project", label: "Paid project running", render: (r: any) => (r.paid_project ? "Yes" : "No") },
        ]}
      />
    </div>
  );
}
