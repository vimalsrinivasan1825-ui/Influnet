"use client";

import { useState } from "react";
import {
  BadgeCheck,
  Building2,
  Clock,
  FolderKanban,
  Send,
  Star,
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
import { AreaChart } from "@/components/ui/chart";
import { DateRangeBar, ErrorBanner, KpiRow, defaultRange, nf, rupees, useInsight } from "@/components/dashboard/admin/kit";
import { canOpenPage } from "@/lib/admin-access";
import { StatCard } from "@/components/ui/stat-card";
import { SectionCard } from "@/components/ui/section-card";
import { Reveal, Stagger } from "@/components/ui/motion";
import { CHART_COLORS, DonutChart } from "@/components/ui/chart";
import { useAdminAccess } from "@/lib/hooks/use-admin-tier";
import { Attention } from "@/components/dashboard/admin/attention";
import type { AdminHomeData } from "./types";

/** The founder report for the chosen period: tiles against the period before, and the daily trend. */
function PeriodNumbers() {
  const [range, setRange] = useState(defaultRange(30));
  const { data, loading, error, reload } = useInsight<any>("founder", range);
  const cur = data?.current ?? {};
  const prev = data?.previous ?? {};
  const series = (data?.series ?? []).map((r: any) => ({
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
              { label: "Signups", value: nf.format(cur.signups ?? 0), current: cur.signups, previous: prev.signups, hint: `${cur.signups_creators ?? 0} creators · ${cur.signups_businesses ?? 0} businesses` },
              { label: "Active users", value: nf.format(cur.active_users ?? 0), current: cur.active_users, previous: prev.active_users },
              { label: "Requests sent", value: nf.format(cur.requests_sent ?? 0), current: cur.requests_sent, previous: prev.requests_sent, hint: `${cur.requests_accepted ?? 0} accepted` },
              { label: "Projects started", value: nf.format(cur.projects_created ?? 0), current: cur.projects_created, previous: prev.projects_created, hint: `${cur.projects_completed ?? 0} completed` },
              { label: "Payments volume", value: rupees(cur.gmv_paise, { compact: true }), current: cur.gmv_paise, previous: prev.gmv_paise, hint: `${cur.payments_paid ?? 0} payments` },
              { label: "Pro revenue", value: rupees(cur.pro_revenue_paise, { compact: true }), current: cur.pro_revenue_paise, previous: prev.pro_revenue_paise },
              { label: "Accounts closed", value: nf.format(cur.deletions ?? 0), current: cur.deletions, previous: prev.deletions, inverse: true },
              { label: "Monthly recurring", value: rupees(data?.totals?.mrr_paise, { compact: true }), hint: `${data?.totals?.active_pro ?? 0} Pro subscribers` },
            ]}
          />
          <SectionCard title="Signups, activity and deals, day by day">
            {loading ? (
              <Skeleton className="h-[260px] w-full" />
            ) : series.length === 0 ? (
              <p className="py-12 text-center text-sm text-content-muted">Nothing recorded in this period.</p>
            ) : (
              <AreaChart
                data={series}
                config={Object.fromEntries(TREND.map((k, i) => [k, { label: k, color: CHART_COLORS[i] }]))}
                areas={TREND.map((k, i) => ({ dataKey: k, color: CHART_COLORS[i] }))}
                height={260}
              />
            )}
          </SectionCard>
        </>
      )}
    </>
  );
}

const TREND = ["Signups", "Active", "Requests", "Projects"];

function Row({
  color,
  label,
  value,
}: {
  color: string;
  label: string;
  value: number;
}) {
  return (
    <div className="flex items-center justify-between py-2.5">
      <div className="flex items-center gap-2.5">
        <span className="size-2 rounded-full" style={{ background: color }} />
        <span className="text-sm text-content-soft">{label}</span>
      </div>
      <span className="text-sm font-semibold text-content tabular-nums">{value.toLocaleString("en-IN")}</span>
    </div>
  );
}

export function AdminHomeView({ data: s }: { data: AdminHomeData }) {
  const { access } = useAdminAccess();
  const isSuperAdmin = access?.tier === "super";
  const may = (page: string) => !!access && canOpenPage(access, page);

  const audience = [
    { name: "Businesses", value: s.total_businesses, fill: CHART_COLORS[0] },
    { name: "Influencers", value: s.total_influencers, fill: CHART_COLORS[1] },
  ];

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

      {/* Standing totals */}
      <Stagger className="grid grid-cols-2 gap-3 lg:grid-cols-4" start={0.05}>
        <StatCard label="Total users" value={nf.format(s.total_users)} icon={<Users />} hint="On the platform" />
        <StatCard label="Businesses" value={nf.format(s.total_businesses)} icon={<Building2 />} hint="Registered brands" />
        <StatCard label="Influencers" value={nf.format(s.total_influencers)} icon={<Star />} hint="Registered creators" />
        <StatCard
          label="Pending approvals"
          value={nf.format(s.pending_approvals)}
          icon={<Clock />}
          hint={s.pending_approvals > 0 ? "Need review" : "All clear"}
        />
      </Stagger>

      {may("/dashboard/admin/founder") && <PeriodNumbers />}

      {/* Breakdown */}
      <div className="grid gap-4 lg:grid-cols-3">
        <Reveal delay={0.1}>
          <SectionCard eyebrow="Audience" title="User mix" className="h-full">
            <DonutChart data={audience} height={200} centerLabel="Users" centerValue={s.total_users} />
          </SectionCard>
        </Reveal>

        <Reveal delay={0.15}>
          <SectionCard
            eyebrow="Collaborations"
            title="Requests"
            className="h-full"
            action={
              <ButtonLink href="/dashboard/admin/collabs" variant="link" size="sm">
                View
              </ButtonLink>
            }
          >
            <div className="-my-2.5 flex flex-col divide-y divide-hairline">
              <Row color="var(--content-muted)" label="Total requests" value={s.total_collabs} />
              <Row color="var(--ok-mark)" label="Active" value={s.active_collabs} />
              <Row color="var(--warn-mark)" label="Pending response" value={s.pending_collabs} />
            </div>
          </SectionCard>
        </Reveal>

        <Reveal delay={0.2}>
          <SectionCard
            eyebrow="Campaigns"
            title="Projects"
            className="h-full"
            action={
              <ButtonLink href="/dashboard/admin/projects" variant="link" size="sm">
                View
              </ButtonLink>
            }
          >
            <div className="-my-2.5 flex flex-col divide-y divide-hairline">
              <Row color="var(--info-mark)" label="Active projects" value={s.active_projects} />
              <Row color="var(--ok-mark)" label="Completed" value={s.completed_projects} />
            </div>
            <div className="mt-4 flex items-center gap-2 rounded-xl border border-hairline bg-surface-muted px-4 py-3">
              <FolderKanban className="size-4 text-content-muted" />
              <span className="text-xs text-content-soft">
                Manage every campaign from the projects console.
              </span>
            </div>
          </SectionCard>
        </Reveal>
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
