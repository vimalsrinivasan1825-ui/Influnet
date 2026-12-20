"use client";

/**
 * Customer tracking — the CRM list of everyone with an account, with the
 * lifecycle stage they have actually reached (migration 159).
 * Source: /api/admin/insights/customers.
 */

import { useEffect, useState } from "react";
import { ExternalLink, Search, Users } from "lucide-react";
import { publicProfileUrl } from "@/lib/site";
import { SegmentedTabs } from "@/components/ui/tabs";
import {
  AdminPage, Badge, Button, DataTable, ExportButton, Input, KpiRow, SectionCard,
  ago, buildQuery, dateOnly, nf, rupees, useInsight,
} from "@/components/dashboard/admin/kit";

const CREATOR_STAGES = ["signed_up", "profile_started", "ownership_confirmed", "verified", "in_conversation", "in_project", "completed_project", "repeat"];
const BUSINESS_STAGES = ["signed_up", "approved", "browsed", "reached_out", "in_project", "paying", "repeat"];

const STAGE_LABEL: Record<string, string> = {
  signed_up: "Signed up", profile_started: "Profile started", ownership_confirmed: "Ownership confirmed",
  verified: "Verified", in_conversation: "In conversation", in_project: "In a project",
  completed_project: "Completed a project", repeat: "Repeat", approved: "Approved",
  browsed: "Browsing", reached_out: "Reached out", paying: "Paying",
};

/** 12400 → "12.4k", 1250000 → "12.5L" (Indian grouping, like the rest of the console). */
function compact(n: number | null | undefined) {
  const v = Number(n) || 0;
  if (v >= 100000) return `${(v / 100000).toFixed(v >= 1000000 ? 0 : 1)}L`;
  if (v >= 1000) return `${(v / 1000).toFixed(v >= 10000 ? 0 : 1)}k`;
  return nf.format(v);
}

const Dash = () => <span className="text-content-muted">—</span>;

/** Name, email, and a link to the person's public Influnet page. */
function NameCell({ r }: { r: any }) {
  return (
    <div className="min-w-0">
      <div className="flex items-center gap-1.5">
        <p className="truncate font-semibold text-content">{r.name || r.company_name || "—"}</p>
        {r.username && (
          <a
            href={publicProfileUrl(r.username)}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
            title={`Open ${publicProfileUrl(r.username).replace(/^https?:\/\//, "")}`}
            className="shrink-0 text-content-muted hover:text-brand"
          >
            <ExternalLink size={12} />
          </a>
        )}
      </div>
      <p className="truncate text-xs text-content-muted">{r.email}</p>
    </div>
  );
}

export default function CustomerTrackingPage() {
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [role, setRole] = useState("");
  const [stage, setStage] = useState("");
  const [tier, setTier] = useState("");
  const [sort, setSort] = useState("recent");
  const [page, setPage] = useState(0);
  const [view, setViewState] = useState<"overview" | "stats">("overview");
  // ?view=stats opens the Statistics tab directly, and the tab stays in the
  // address so a reload or a shared link keeps it.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("view") === "stats") setViewState("stats");
  }, []);
  const setView = (v: "overview" | "stats") => {
    setViewState(v);
    const url = new URL(window.location.href);
    if (v === "stats") url.searchParams.set("view", "stats");
    else url.searchParams.delete("view");
    window.history.replaceState(null, "", url);
  };

  const params = { search: query, role, stage, tier, sort, limit: 50, offset: page * 50 };
  const { data, loading, error, reload } = useInsight<any>("customers", null, params);
  const summary = data?.summary ?? {};
  const viewsSince = summary.profile_views_since as string | null | undefined;
  const stages = role === "business_owner" ? BUSINESS_STAGES : role === "influencer" ? CREATOR_STAGES : [...new Set([...CREATOR_STAGES, ...BUSINESS_STAGES])];

  return (
    <AdminPage
      eyebrow="Workspace"
      title="Customer tracking"
      subtitle="Everyone on the platform, what stage they reached, and what they are worth"
      icon={<Users />}
      error={error}
      actions={<ExportButton path={`/api/admin/insights/customers?${buildQuery(null, { ...params, limit: 500, format: "csv" })}`} filename="influnet-customers.csv" />}
    >
      <KpiRow
        loading={loading}
        items={[
          { label: "Creators", value: nf.format(summary.creators ?? 0) },
          { label: "Businesses", value: nf.format(summary.businesses ?? 0), tone: "info" },
          { label: "On Pro", value: nf.format(summary.pro ?? 0), tone: "warning" },
          { label: "Dormant 14d+", value: nf.format(summary.dormant_14d ?? 0), tone: "neutral" },
        ]}
      />

      <SectionCard
        eyebrow={`${nf.format(data?.total ?? 0)} people`}
        title="Directory"
        bodyClassName="px-0 sm:px-0"
        action={
          <div className="flex flex-wrap items-center gap-2">
            <form
              onSubmit={(e) => { e.preventDefault(); setPage(0); setQuery(search); }}
              className="flex items-center gap-1.5"
            >
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Name, email, company…"
                className="h-8 w-48 text-xs"
              />
              <Button type="submit" variant="surface" size="sm"><Search /></Button>
            </form>
            <Select value={role} onChange={(v) => { setRole(v); setStage(""); setPage(0); }} options={[["", "All roles"], ["influencer", "Creators"], ["business_owner", "Businesses"]]} />
            <Select value={stage} onChange={(v) => { setStage(v); setPage(0); }} options={[["", "All stages"], ...stages.map((s) => [s, STAGE_LABEL[s] ?? s] as [string, string])]} />
            <Select value={tier} onChange={(v) => { setTier(v); setPage(0); }} options={[["", "All plans"], ["free", "Free"], ["pro", "Pro"]]} />
            <Select value={sort} onChange={(v) => { setSort(v); setPage(0); }} options={[["recent", "Recently active"], ["gmv", "Highest value"], ["projects", "Most projects"], ["followers", "Most followers"], ["views", "Most profile views"], ["requests", "Most requests"], ["oldest", "Oldest first"]]} />
          </div>
        }
      >
        <SegmentedTabs
          className="mx-5 mb-3 sm:mx-6"
          tabs={[{ value: "overview", label: "Overview" }, { value: "stats", label: "Statistics" }]}
          value={view}
          onValueChange={setView}
        />
        {view === "stats" && (
          <p className="px-5 pb-3 text-xs text-content-muted sm:px-6">
            Requests are those received (creators) or sent (businesses). Profile views count one per visitor per day
            {viewsSince ? `, recorded since ${dateOnly(viewsSince)}` : ", recorded from this release on"}.
          </p>
        )}
        <DataTable
          loading={loading}
          rows={data?.rows ?? []}
          total={data?.total}
          page={page}
          onPage={(p) => { setPage(p); reload(); }}
          onRowClick={(r: any) => { window.location.href = `/dashboard/admin/users/${r.id}`; }}
          columns={view === "overview" ? [
            { key: "name", label: "Name", render: (r: any) => <NameCell r={r} /> },
            { key: "role", label: "Role", render: (r: any) => <Badge variant={r.role === "influencer" ? "brand" : "info"} size="sm">{r.role === "influencer" ? "Creator" : "Business"}</Badge> },
            { key: "stage", label: "Stage", render: (r: any) => <Badge variant="neutral" size="sm">{STAGE_LABEL[r.stage] ?? r.stage}</Badge> },
            { key: "tier", label: "Plan", render: (r: any) => (r.tier === "pro" ? <Badge variant="pro" size="sm">Pro</Badge> : <span className="text-xs text-content-muted">Free</span>) },
            { key: "city", label: "City", render: (r: any) => r.city || "—" },
            { key: "projects", label: "Projects", align: "right", render: (r: any) => `${r.completed}/${r.projects}` },
            { key: "value", label: "Value", align: "right", render: (r: any) => rupees((r.paid_paise ?? 0) + (r.earned_paise ?? 0), { compact: true }) },
            { key: "last_active_at", label: "Last active", align: "right", render: (r: any) => <span title={dateOnly(r.last_active_at)}>{ago(r.last_active_at)}</span> },
          ] : [
            { key: "name", label: "Name", render: (r: any) => <NameCell r={r} /> },
            { key: "social_handles", label: "Socials", align: "right", render: (r: any) => (r.role === "influencer" ? nf.format(r.social_handles ?? 0) : <Dash />) },
            { key: "followers", label: "Followers", align: "right", render: (r: any) => (r.role === "influencer" ? <span title={nf.format(r.followers ?? 0)}>{compact(r.followers)}</span> : <Dash />) },
            { key: "portfolio_items", label: "Portfolio", align: "right", render: (r: any) => (r.role === "influencer" ? nf.format(r.portfolio_items ?? 0) : <Dash />) },
            { key: "profile_views", label: "Profile views", align: "right", render: (r: any) => (r.role === "influencer" ? <span title={`${nf.format(r.profile_views_30d ?? 0)} in the last 30 days`}>{nf.format(r.profile_views ?? 0)}</span> : <Dash />) },
            { key: "requests_in", label: "Requests", align: "right", render: (r: any) => nf.format(r.role === "influencer" ? (r.requests_received ?? 0) : (r.requests_sent ?? 0)) },
            { key: "requests_accepted", label: "Accepted", align: "right", render: (r: any) => nf.format(r.requests_accepted ?? 0) },
            { key: "requests_declined", label: "Rejected", align: "right", render: (r: any) => nf.format(r.requests_declined ?? 0) },
            { key: "requests_on_hold", label: "On hold", align: "right", render: (r: any) => nf.format(r.requests_on_hold ?? 0) },
            { key: "requests_pending", label: "Awaiting", align: "right", render: (r: any) => nf.format(r.requests_pending ?? 0) },
            { key: "projects", label: "Projects", align: "right", render: (r: any) => nf.format(r.projects ?? 0) },
            { key: "invoices", label: "Invoices", align: "right", render: (r: any) => <span title={`${nf.format(r.tax_invoices ?? 0)} tax invoices`}>{nf.format(r.invoices ?? 0)}</span> },
          ]}
        />
      </SectionCard>
    </AdminPage>
  );
}

function Select({ value, onChange, options }: { value: string; onChange: (v: string) => void; options: [string, string][] }) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="h-8 rounded-lg border border-hairline-strong bg-surface-card py-0 pl-2.5 pr-7 text-xs font-semibold text-content-soft"
    >
      {options.map(([v, label]) => (
        <option key={v} value={v}>{label}</option>
      ))}
    </select>
  );
}
