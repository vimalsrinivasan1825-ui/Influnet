"use client";

import { useState } from "react";
import {
  BadgeCheck,
  Send,
  Users,
  HeartPulse,
  PlugZap,
  ClipboardList,
  Inbox,
  Bug,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { AreaChart, ChartLegend, CompareBars, MixBar } from "@/components/ui/chart";
import { DateRangeBar, ErrorBanner, KpiRow, defaultRange, nf, rupees, useInsight } from "@/components/dashboard/admin/kit";
import { canOpenPage } from "@/lib/admin-access";
import { SectionCard } from "@/components/ui/section-card";
import { Reveal } from "@/components/ui/motion";
import { CHART_COLORS } from "@/components/ui/chart";
import { useAdminAccess } from "@/lib/hooks/use-admin-tier";
import { Attention } from "@/components/dashboard/admin/attention";
import type { AdminHomeData } from "./types";

/** The founder report for the chosen period: tiles against the period before, and the daily trends. */
function PeriodNumbers() {
  const [range, setRange] = useState(defaultRange(30));
  const { data, loading, error, reload } = useInsight<any>("founder", range);
  const cur = data?.current ?? {};
  const prev = data?.previous ?? {};
  const daily: any[] = data?.series ?? [];
  const trend = (key: string) => daily.map((r) => Number(r[key] ?? 0));
  const series = daily.map((r) => ({
    name: new Date(r.day).toLocaleDateString("en-IN", { day: "numeric", month: "short" }),
    Signups: r.signups,
    Active: r.active,
    Requests: r.requests,
    Projects: r.projects,
  }));

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-[0.9375rem] font-semibold text-content">This period, against the one before</h2>
        <DateRangeBar range={range} onChange={setRange} onRefresh={reload} />
      </div>
      {error ? (
        <ErrorBanner message={error} />
      ) : (
        <>
          <KpiRow
            loading={loading}
            items={[
              { label: "Signups", value: nf.format(cur.signups ?? 0), current: cur.signups, previous: prev.signups, hint: `${cur.signups_creators ?? 0} creators · ${cur.signups_businesses ?? 0} businesses`, trend: trend("signups") },
              { label: "Active users", value: nf.format(cur.active_users ?? 0), current: cur.active_users, previous: prev.active_users, trend: trend("active") },
              { label: "Requests sent", value: nf.format(cur.requests_sent ?? 0), current: cur.requests_sent, previous: prev.requests_sent, hint: `${cur.requests_accepted ?? 0} accepted`, trend: trend("requests") },
              { label: "Projects started", value: nf.format(cur.projects_created ?? 0), current: cur.projects_created, previous: prev.projects_created, hint: `${cur.projects_completed ?? 0} completed`, trend: trend("projects") },
              { label: "Payments volume", value: rupees(cur.gmv_paise, { compact: true }), current: cur.gmv_paise, previous: prev.gmv_paise, hint: `${cur.payments_paid ?? 0} payments`, trend: trend("gmv_paise") },
              { label: "Pro revenue", value: rupees(cur.pro_revenue_paise, { compact: true }), current: cur.pro_revenue_paise, previous: prev.pro_revenue_paise, trend: trend("pro_paise") },
              { label: "Accounts closed", value: nf.format(cur.deletions ?? 0), current: cur.deletions, previous: prev.deletions, inverse: true },
              { label: "Monthly recurring", value: rupees(data?.totals?.mrr_paise, { compact: true }), hint: `${data?.totals?.active_pro ?? 0} Pro subscribers` },
            ]}
          />
          {loading ? (
            <Skeleton className="h-[300px] w-full rounded-xl" />
          ) : series.length === 0 ? (
            <SectionCard title="Day by day">
              <p className="py-12 text-center text-sm text-content-muted">Nothing recorded in this period.</p>
            </SectionCard>
          ) : (
            <div className="grid gap-4 xl:grid-cols-2">
              <SectionCard title="Active users per day">
                <AreaChart data={series} config={{ Active: { label: "Active users", color: CHART_COLORS[0] } }} areas={[{ dataKey: "Active", color: CHART_COLORS[0] }]} height={240} />
              </SectionCard>
              <SectionCard title="Signups, requests and new projects per day" bodyClassName="flex flex-col gap-3">
                <ChartLegend items={DEALS.map((k, i) => ({ label: k, color: CHART_COLORS[i] }))} />
                <AreaChart
                  data={series}
                  config={Object.fromEntries(DEALS.map((k, i) => [k, { label: k, color: CHART_COLORS[i] }]))}
                  areas={DEALS.map((k, i) => ({ dataKey: k, color: CHART_COLORS[i] }))}
                  height={212}
                />
              </SectionCard>
            </div>
          )}
          {!loading && (
            <SectionCard title="From request to finished work" eyebrow="What happened in each period">
              <CompareBars
                rows={[
                  { label: "Requests sent", current: cur.requests_sent ?? 0, previous: prev.requests_sent ?? 0 },
                  { label: "Requests accepted", current: cur.requests_accepted ?? 0, previous: prev.requests_accepted ?? 0 },
                  { label: "Projects started", current: cur.projects_created ?? 0, previous: prev.projects_created ?? 0 },
                  { label: "Projects completed", current: cur.projects_completed ?? 0, previous: prev.projects_completed ?? 0 },
                ]}
              />
            </SectionCard>
          )}
        </>
      )}
    </>
  );
}

const DEALS = ["Signups", "Requests", "Projects"];

export function AdminHomeView({ data: s }: { data: AdminHomeData }) {
  const { access } = useAdminAccess();
  const isSuperAdmin = access?.tier === "super";
  const may = (page: string) => !!access && canOpenPage(access, page);

  return (
    <div className="admin-page">
      <PageHeader
        title="Overview"
        subtitle="What is waiting for you, how the period is going, and where the platform stands."
        actions={
          <>
            {may("/dashboard/admin/approvals") && (
              <ButtonLink href="/dashboard/admin/approvals" variant="brand" size="sm">
                <BadgeCheck /> Approvals
                {s.pending_approvals > 0 && (
                  <span className="ml-1 rounded-full bg-white/25 px-1.5 text-[0.6875rem] font-bold">{s.pending_approvals}</span>
                )}
              </ButtonLink>
            )}
            {may("/dashboard/admin/users") && (
              <ButtonLink href="/dashboard/admin/users" variant="surface" size="sm">
                <Users /> All users
              </ButtonLink>
            )}
          </>
        }
      />

      <Attention />

      {may("/dashboard/admin/founder") && <PeriodNumbers />}

      {/* Where the platform stands today. */}
      <div className="grid gap-4 lg:grid-cols-3">
        <SectionCard eyebrow="People" title={`${nf.format(s.total_users)} users`} className="h-full">
          <MixBar
            parts={[
              { label: "Creators", value: s.total_influencers },
              { label: "Businesses", value: s.total_businesses },
              { label: "Team", value: Math.max(0, s.total_users - s.total_influencers - s.total_businesses) },
            ].filter((p) => p.label !== "Team" || p.value > 0)}
          />
        </SectionCard>
        <SectionCard
          eyebrow="Requests"
          title={`${nf.format(s.total_collabs)} in all`}
          className="h-full"
          action={<ButtonLink href="/dashboard/admin/collabs" variant="link" size="sm">View</ButtonLink>}
        >
          <MixBar
            parts={[
              { label: "Active", value: s.active_collabs, color: CHART_COLORS[0] },
              { label: "Waiting for a reply", value: s.pending_collabs, color: CHART_COLORS[1] },
              { label: "Everything else", value: Math.max(0, s.total_collabs - s.active_collabs - s.pending_collabs), color: "var(--hairline-strong)" },
            ]}
          />
        </SectionCard>
        <SectionCard
          eyebrow="Projects"
          title={`${nf.format(s.active_projects + s.completed_projects)} running or finished`}
          className="h-full"
          action={<ButtonLink href="/dashboard/admin/projects" variant="link" size="sm">View</ButtonLink>}
        >
          <MixBar
            parts={[
              { label: "Running", value: s.active_projects },
              { label: "Completed", value: s.completed_projects },
            ]}
          />
        </SectionCard>
      </div>

      <Reveal delay={0.24}>
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-hairline bg-surface-card px-5 py-4 shadow-[var(--shadow-card)]">
          <Badge variant="brand" size="md">
            <Send /> Quick actions
          </Badge>
          <ButtonLink href="/dashboard/admin/approvals" variant="ghost" size="sm">
            Review approvals
          </ButtonLink>
          <ButtonLink href="/dashboard/admin/users" variant="ghost" size="sm">
            Manage users
          </ButtonLink>
          <ButtonLink href="/dashboard/admin/collabs" variant="ghost" size="sm">
            Inspect requests
          </ButtonLink>
          {isSuperAdmin ? (
            <>
              <ButtonLink href="/dashboard/admin/health" variant="ghost" size="sm">
                <HeartPulse className="size-3.5 mr-1" /> System health
              </ButtonLink>
              <ButtonLink href="/dashboard/admin/observability" variant="ghost" size="sm">
                <Bug className="size-3.5 mr-1" /> Observability
              </ButtonLink>
              <ButtonLink href="/dashboard/admin/vendors" variant="ghost" size="sm">
                <PlugZap className="size-3.5 mr-1" /> Vendors & breakers
              </ButtonLink>
              <ButtonLink href="/dashboard/admin/issues" variant="ghost" size="sm">
                <ClipboardList className="size-3.5 mr-1" /> Issues & fixes
              </ButtonLink>
            </>
          ) : (
            <>
              <ButtonLink href="/dashboard/admin/support" variant="ghost" size="sm">
                <Inbox className="size-3.5 mr-1" /> Support tickets
              </ButtonLink>
              <ButtonLink href="/dashboard/admin/feedback" variant="ghost" size="sm">
                Feedback
              </ButtonLink>
            </>
          )}
        </div>
      </Reveal>
    </div>
  );
}
