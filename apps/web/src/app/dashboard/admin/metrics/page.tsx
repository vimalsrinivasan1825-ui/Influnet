"use client";

/**
 * Daily metrics — the per-day table the client's other consoles call "Daily
 * User Metrics" and "Daily Order Metrics", in two tabs over one dataset.
 * Source: /api/admin/insights/daily (migration 158).
 */

import { useCallback, useState } from "react";
import { CalendarDays } from "lucide-react";
import { AreaChart, CHART_COLORS } from "@/components/ui/chart";
import { SegmentedTabs } from "@/components/ui/tabs";
import {
  AdminPage, DataTable, DateRangeBar, ExportButton, KpiRow, SectionCard,
  buildQuery, defaultRange, nf, rupees, useInsight,
} from "@/components/dashboard/admin/kit";
import { DailyPeopleDialog, type DailyCell } from "@/components/dashboard/admin/daily-people-dialog";
import { allows } from "@/lib/admin-access";
import { useAdminAccess } from "@/lib/hooks/use-admin-tier";

type Tab = "users" | "marketplace";

export default function DailyMetricsPage() {
  const [range, setRange] = useState(defaultRange(30));
  const [tab, setTab] = useState<Tab>("users");
  const { data, loading, error, reload } = useInsight<any[]>("daily", range);

  // Names and contacts need a section that already shows them; the database
  // checks the same thing (migration 219).
  const { access } = useAdminAccess();
  const canOpen = !!access && (allows(access, "customers", "view") || allows(access, "users", "view"));
  const [open, setOpen] = useState<DailyCell | null>(null);
  const close = useCallback(() => setOpen(null), []);

  /** A count that opens the people behind it. */
  const people = (key: string, label: string) => ({
    key,
    label,
    align: "right" as const,
    render: (r: any) => {
      const n = Number(r[key]) || 0;
      if (!n || !canOpen) return nf.format(n);
      return (
        <button
          type="button"
          aria-label={`${label}, ${r.day}: ${n}. Show people`}
          className="font-semibold text-brand underline underline-offset-2 hover:no-underline"
          onClick={() => setOpen({ day: r.day, metric: key, label })}
        >
          {nf.format(n)}
        </button>
      );
    },
  });

  const rows = [...(data ?? [])].reverse();
  const sum = (key: string) => (data ?? []).reduce((acc: number, r: any) => acc + (Number(r[key]) || 0), 0);
  const latest = (data ?? [])[(data ?? []).length - 1] ?? {};

  const chart = (data ?? []).map((r: any) => ({
    name: new Date(r.day).toLocaleDateString("en-IN", { day: "numeric", month: "short" }),
    ...(tab === "users"
      ? { DAU: r.dau, WAU: r.wau, Signups: (r.signups_creators ?? 0) + (r.signups_businesses ?? 0) }
      : { Requests: r.requests_sent, Projects: r.projects_created, Completed: r.projects_completed }),
  }));

  return (
    <AdminPage
      eyebrow="Workspace"
      title="Daily metrics"
      subtitle="One row per day, IST. Every column is derived from the database, not sampled."
      icon={<CalendarDays />}
      error={error}
      actions={
        <DateRangeBar
          range={range}
          onChange={setRange}
          onRefresh={reload}
          right={<ExportButton path={`/api/admin/insights/daily?${buildQuery(range, { format: "csv" })}`} filename={`influnet-daily-${range.from}.csv`} />}
        />
      }
    >
      <SegmentedTabs
        value={tab}
        onValueChange={(v) => setTab(v as Tab)}
        tabs={[
          { value: "users", label: "Users" },
          { value: "marketplace", label: "Marketplace & money" },
        ]}
      />

      {tab === "users" ? (
        <KpiRow
          loading={loading}
          items={[
            { label: "Signups in range", value: nf.format(sum("signups_creators") + sum("signups_businesses")), hint: `${nf.format(sum("signups_creators"))} creators` },
            { label: "DAU (latest day)", value: nf.format(latest.dau ?? 0), tone: "info" },
            { label: "WAU (latest day)", value: nf.format(latest.wau ?? 0), tone: "info" },
            { label: "Verified in range", value: nf.format(sum("verified")), tone: "success" },
          ]}
        />
      ) : (
        <KpiRow
          loading={loading}
          items={[
            { label: "Requests", value: nf.format(sum("requests_sent")) },
            { label: "Projects started", value: nf.format(sum("projects_created")), tone: "info" },
            { label: "Completed", value: nf.format(sum("projects_completed")), tone: "success" },
            { label: "GMV", value: rupees(sum("gmv_paise"), { compact: true }), tone: "success" },
          ]}
        />
      )}

      <SectionCard eyebrow={`${range.from} → ${range.to}`} title="Trend">
        {chart.length === 0 ? (
          <p className="py-12 text-center text-sm text-content-muted">No data in this range.</p>
        ) : (
          <AreaChart
            data={chart}
            config={
              tab === "users"
                ? { DAU: { label: "DAU", color: CHART_COLORS[0] }, WAU: { label: "WAU", color: CHART_COLORS[1] }, Signups: { label: "Signups", color: CHART_COLORS[2] } }
                : { Requests: { label: "Requests", color: CHART_COLORS[0] }, Projects: { label: "Projects", color: CHART_COLORS[1] }, Completed: { label: "Completed", color: CHART_COLORS[2] } }
            }
            areas={
              tab === "users"
                ? [{ dataKey: "DAU" }, { dataKey: "WAU" }, { dataKey: "Signups" }]
                : [{ dataKey: "Requests" }, { dataKey: "Projects" }, { dataKey: "Completed" }]
            }
            height={250}
          />
        )}
      </SectionCard>

      {open && <DailyPeopleDialog key={`${open.day}${open.metric}`} cell={open} onClose={close} />}

      <SectionCard eyebrow={canOpen ? "Click a number to see the people" : "Detail"} title="Day by day" bodyClassName="px-0 sm:px-0">
        <DataTable
          loading={loading}
          rows={rows}
          columns={
            tab === "users"
              ? [
                  { key: "day", label: "Day" },
                  people("signups_creators", "New creators"),
                  people("signups_businesses", "New businesses"),
                  people("verified", "Verified"),
                  people("dau", "DAU"),
                  people("new_active", "First-time active"),
                  people("wau", "WAU"),
                  people("mau", "MAU"),
                  people("deletions", "Deleted"),
                ]
              : [
                  { key: "day", label: "Day" },
                  people("requests_sent", "Requests"),
                  people("requests_accepted", "Accepted"),
                  people("proposals_sent", "Proposals"),
                  people("projects_created", "Projects"),
                  people("projects_completed", "Completed"),
                  people("campaigns_published", "Campaigns"),
                  people("applications", "Applications"),
                  people("payments_paid", "Payments"),
                  { key: "gmv", label: "GMV", align: "right", render: (r: any) => rupees(r.gmv_paise) },
                  people("pro_paid", "Pro"),
                ]
          }
        />
      </SectionCard>
    </AdminPage>
  );
}
