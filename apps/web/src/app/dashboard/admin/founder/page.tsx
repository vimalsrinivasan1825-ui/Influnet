"use client";

/**
 * Founder dashboard — "is the business working?" on one screen.
 *
 * Every tile carries a delta against the previous period of the same length,
 * because a number with nothing to compare it to tells you almost nothing.
 * Source: /api/admin/insights/founder (migration 158).
 */

import { useState } from "react";
import {
  BadgeCheck, Building2, CircleDollarSign, Crown, FolderKanban,
  LineChart, Send, Sparkles, Users, Wallet,
} from "lucide-react";
import { AreaChart, BarChart, CHART_COLORS, ChartLegend, Meter } from "@/components/ui/chart";
import {
  AdminPage, DateRangeBar, ExportButton, KpiRow, SectionCard, StatRows,
  buildQuery, defaultRange, nf, pct, rupees, useInsight,
} from "@/components/dashboard/admin/kit";

export default function FounderDashboardPage() {
  const [range, setRange] = useState(defaultRange(30));
  const { data, loading, error, reload } = useInsight<any>("founder", range);

  const cur = data?.current ?? {};
  const prev = data?.previous ?? {};
  const totals = data?.totals ?? {};
  const activity = data?.activity ?? {};
  const liquidity = data?.liquidity ?? {};
  const topNiches = data?.top_niches ?? [];
  const topBrands = data?.top_brands ?? [];
  const campaignSuccess = data?.campaign_success ?? {};
  const earningsDistribution = data?.creator_earnings_distribution ?? [];
  const series = (data?.series ?? []).map((r: any) => ({
    name: new Date(r.day).toLocaleDateString("en-IN", { day: "numeric", month: "short" }),
    Signups: r.signups,
    Active: r.active,
    Requests: r.requests,
    Projects: r.projects,
    GMV: Math.round((r.gmv_paise ?? 0) / 100),
    Pro: Math.round((r.pro_paise ?? 0) / 100),
    "Failure rate": r.payment_failure_rate_pct ?? 0,
  }));

  const daily: any[] = data?.series ?? [];
  const day = (key: string) => daily.map((r) => Number(r[key] ?? 0));

  return (
    <AdminPage
      eyebrow="Workspace"
      title="Founder dashboard"
      subtitle="Growth, liquidity and money for the selected period, against the period before it"
      icon={<LineChart />}
      error={error}
      actions={
        <DateRangeBar
          range={range}
          onChange={setRange}
          onRefresh={reload}
          right={<ExportButton path={`/api/admin/insights/founder?${buildQuery(range, { format: "csv" })}`} filename={`influnet-founder-${range.from}.csv`} />}
        />
      }
    >
      <KpiRow
        loading={loading}
        items={[
          { label: "Signups", value: nf.format(cur.signups ?? 0), current: cur.signups, previous: prev.signups, trend: day("signups"), icon: <Users />, hint: `${cur.signups_creators ?? 0} creators · ${cur.signups_businesses ?? 0} businesses` },
          { label: "Active users", value: nf.format(cur.active_users ?? 0), current: cur.active_users, previous: prev.active_users, trend: day("active"), tone: "info", icon: <Sparkles />, hint: `DAU ${activity.dau ?? 0} · MAU ${activity.mau ?? 0}` },
          { label: "GMV", value: rupees(cur.gmv_paise, { compact: true }), current: cur.gmv_paise, previous: prev.gmv_paise, trend: day("gmv_paise"), tone: "success", icon: <CircleDollarSign />, hint: `${cur.payments_paid ?? 0} payments` },
          { label: "Pro revenue", value: rupees(cur.pro_revenue_paise, { compact: true }), current: cur.pro_revenue_paise, previous: prev.pro_revenue_paise, trend: day("pro_paise"), tone: "warning", icon: <Crown />, hint: `MRR ${rupees(totals.mrr_paise, { compact: true })}` },
        ]}
      />

      <KpiRow
        loading={loading}
        items={[
          { label: "Requests", value: nf.format(cur.requests_sent ?? 0), current: cur.requests_sent, previous: prev.requests_sent, trend: day("requests"), icon: <Send />, tone: "brand", hint: `${cur.requests_accepted ?? 0} accepted` },
          { label: "Projects started", value: nf.format(cur.projects_created ?? 0), current: cur.projects_created, previous: prev.projects_created, trend: day("projects"), icon: <FolderKanban />, tone: "info" },
          { label: "Projects completed", value: nf.format(cur.projects_completed ?? 0), current: cur.projects_completed, previous: prev.projects_completed, icon: <BadgeCheck />, tone: "success" },
          { label: "Deletions", value: nf.format(cur.deletions ?? 0), current: cur.deletions, previous: prev.deletions, icon: <Building2 />, tone: cur.deletions > 0 ? "warning" : "neutral", inverse: true, hint: "Accounts closed" },
        ]}
      />

      <div className="grid gap-4 lg:grid-cols-3">
        <SectionCard
          eyebrow="Trend"
          title="Signups, requests and new projects"
          className="lg:col-span-2"
          action={<ChartLegend items={[{ label: "Signups", color: CHART_COLORS[0] }, { label: "Requests", color: CHART_COLORS[1] }, { label: "Projects", color: CHART_COLORS[2] }]} />}
        >
          {series.length === 0 ? (
            <p className="py-12 text-center text-sm text-content-muted">No data in this range.</p>
          ) : (
            <AreaChart
              data={series}
              config={{
                Signups: { label: "Signups", color: CHART_COLORS[0] },
                Requests: { label: "Requests", color: CHART_COLORS[1] },
                Projects: { label: "Projects", color: CHART_COLORS[2] },
              }}
              areas={[
                { dataKey: "Signups", color: CHART_COLORS[0] },
                { dataKey: "Requests", color: CHART_COLORS[1] },
                { dataKey: "Projects", color: CHART_COLORS[2] },
              ]}
              height={260}
            />
          )}
        </SectionCard>

        <SectionCard eyebrow="Right now" title="Platform totals" bodyClassName="flex flex-col gap-5">
          <Meter label="Creators verified" value={totals.verified_creators ?? 0} max={totals.creators ?? 0} />
          <Meter label="Businesses approved" value={totals.approved_businesses ?? 0} max={totals.businesses ?? 0} />
          <StatRows
            rows={[
              { label: "Active projects", value: totals.active_projects ?? 0 },
              { label: "Live campaigns", value: totals.live_campaigns ?? 0 },
              { label: "Pro subscribers", value: totals.active_pro ?? 0 },
            ]}
          />
        </SectionCard>
      </div>

      <SectionCard eyebrow="Trend" title="Active users per day">
        {series.length === 0 ? (
          <p className="py-12 text-center text-sm text-content-muted">No data in this range.</p>
        ) : (
          <AreaChart data={series} config={{ Active: { label: "Active users", color: CHART_COLORS[0] } }} areas={[{ dataKey: "Active", color: CHART_COLORS[0] }]} height={200} />
        )}
      </SectionCard>

      <div className="grid gap-4 lg:grid-cols-3">
        <SectionCard
          eyebrow="Money"
          title="Revenue per day"
          className="lg:col-span-2"
          action={<ChartLegend items={[{ label: "Creator payments", color: CHART_COLORS[2] }, { label: "Pro", color: CHART_COLORS[3] }]} />}
        >
          {series.length === 0 ? (
            <p className="py-12 text-center text-sm text-content-muted">No payments in this range.</p>
          ) : (
            <BarChart
              data={series}
              config={{ GMV: { label: "Creator payments (₹)", color: CHART_COLORS[2] }, Pro: { label: "Pro (₹)", color: CHART_COLORS[3] } }}
              bars={[
                { dataKey: "GMV", color: CHART_COLORS[2], stackId: "money" },
                { dataKey: "Pro", color: CHART_COLORS[3], stackId: "money" },
              ]}
              stacked
              height={240}
              prefix="₹"
            />
          )}
        </SectionCard>

        <SectionCard eyebrow="Health" title="Liquidity & queues">
          <div className="flex flex-col gap-3">
            <Metric label="Requests answered in 48h" value={pct(cur.answered_within_48h_pct, 0)} />
            <Metric label="Requests that became projects" value={pct(liquidity.request_to_project_pct, 0)} />
            <Metric label="Live campaigns with applicants" value={pct(liquidity.live_campaigns_with_applications_pct, 0)} />
            <Metric label="Creators who ever had a project" value={pct(liquidity.creators_with_project_pct, 0)} />
            <Metric
              label="Published campaigns that closed a deal"
              value={`${pct(campaignSuccess.success_rate_pct, 0)} (${campaignSuccess.with_completed_project ?? 0}/${campaignSuccess.published ?? 0})`}
            />
            <Metric label="Stickiness (DAU ÷ MAU)" value={pct(activity.stickiness, 0)} />
            <div className="mt-1 grid grid-cols-2 gap-2">
              <Queue label="Pending approvals" value={totals.pending_approvals ?? 0} href="/dashboard/admin/approvals" />
              <Queue label="Verifications" value={totals.pending_verifications ?? 0} href="/dashboard/admin/approvals" />
              <Queue label="Open tickets" value={totals.open_tickets ?? 0} href="/dashboard/admin/support" />
              <Queue label="Open reports" value={totals.open_reports ?? 0} href="/dashboard/admin/reports" />
            </div>
          </div>
        </SectionCard>
      </div>

      <SectionCard eyebrow="Lifetime" title="Since day one" bodyClassName="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Big label="Creator payments" value={rupees(totals.lifetime_gmv_paise, { compact: true })} icon={<Wallet />} />
        <Big label="Pro revenue" value={rupees(totals.lifetime_pro_paise, { compact: true })} icon={<Crown />} />
        <Big label="People" value={nf.format(totals.users ?? 0)} icon={<Users />} />
        <Big label="MRR" value={rupees(totals.mrr_paise, { compact: true })} icon={<CircleDollarSign />} />
      </SectionCard>

      <div className="grid gap-4 lg:grid-cols-2">
        <SectionCard eyebrow="Lifetime" title="Top niches by GMV">
          <StatRows
            rows={topNiches.map((n: any) => ({ label: `${n.niche} · ${n.projects} projects`, value: n.gmv_paise ?? 0 }))}
            formatter={(v) => rupees(v, { compact: true })}
          />
        </SectionCard>
        <SectionCard eyebrow="Lifetime" title="Top-spending brands">
          <StatRows
            rows={topBrands.map((b: any) => ({ label: `${b.company_name ?? "Unnamed"} · ${b.projects} projects`, value: b.gmv_paise ?? 0 }))}
            formatter={(v) => rupees(v, { compact: true })}
          />
        </SectionCard>
      </div>

      <SectionCard eyebrow="Lifetime" title="Creator earnings distribution">
        <StatRows rows={earningsDistribution.map((b: any) => ({ label: b.bucket, value: b.creators ?? 0 }))} />
      </SectionCard>

      <SectionCard eyebrow="Money" title="Payment failure rate">
        {series.length === 0 ? (
          <p className="py-12 text-center text-sm text-content-muted">No payments in this range.</p>
        ) : (
          <AreaChart
            data={series}
            config={{ "Failure rate": { label: "Failed ÷ (failed + paid), %", color: CHART_COLORS[4] ?? CHART_COLORS[0] } }}
            areas={[{ dataKey: "Failure rate", color: CHART_COLORS[4] ?? CHART_COLORS[0] }]}
            height={160}
          />
        )}
      </SectionCard>
    </AdminPage>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-hairline pb-2 last:border-0">
      <span className="text-sm text-content-soft">{label}</span>
      <span className="text-sm font-semibold tabular-nums text-content">{value}</span>
    </div>
  );
}

function Queue({ label, value, href }: { label: string; value: number; href: string }) {
  return (
    <a
      href={href}
      className="rounded-xl border border-hairline bg-surface-muted px-3 py-2 transition-colors hover:border-brand"
    >
      <p className="text-[0.625rem] font-bold uppercase tracking-[0.08em] text-content-muted">{label}</p>
      <p className="text-lg font-semibold tabular-nums text-content">{value}</p>
    </a>
  );
}

function Big({ label, value, icon }: { label: string; value: string; icon: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-hairline bg-surface-muted px-4 py-3">
      <span className="flex size-8 items-center justify-center rounded-lg bg-brand-soft text-brand [&_svg]:size-4">{icon}</span>
      <p className="mt-2 text-xl font-semibold tracking-tight text-content">{value}</p>
      <p className="text-xs font-medium text-content-muted">{label}</p>
    </div>
  );
}
