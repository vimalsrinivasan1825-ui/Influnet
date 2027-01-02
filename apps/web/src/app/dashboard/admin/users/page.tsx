"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { AlertTriangle, FlaskConical, Loader2, RefreshCw, Search, Trash2, UserCheck, Users } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { adminDataChanged, useAdminData } from "@/lib/admin-store";
import { usePeek } from "@/components/dashboard/admin/person-peek";
import { Linked } from "@/components/dashboard/admin/linked";
import { NO_FILTERS, USERS_PAGE_SIZE, readUsersQuery, statusOf, usersPath, type RoleFilter, type UserFilters, type UserKind } from "@/lib/admin-user-filter";
import { dateOnly, timeOnly } from "@/components/dashboard/admin/kit";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input, InputGroup, Select } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TBody, THead, TRow } from "@/components/ui/table";
import { SegmentedTabs } from "@/components/ui/tabs";
import { Meter, MixBar } from "@/components/ui/chart";
import { SectionCard } from "@/components/ui/section-card";

interface PlatformUser {
  id: string;
  role: string;
  email: string;
  name: string;
  phone: string | null;
  location: string | null;
  created_at: string;
  /** From auth.users. null when the account has never signed in. */
  last_sign_in_at: string | null;
  /** Last use of the app or site, or last sign-in, whichever is later. */
  last_seen_at?: string | null;
  verification_status?: string;
  company_name?: string;
  business_industry?: string;
  approval_status?: string;
  username?: string;
  niche?: string[];
  /** True for an auth user with no profiles row — a stalled signup. */
  orphaned?: boolean;
  email_confirmed?: boolean;
  /** Migration 212: flagged by the team as a test account. */
  is_test_user?: boolean;
}

interface UsersPage {
  users: PlatformUser[];
  /** Everyone the filters find, not only this page. */
  total: number;
  roles: Record<RoleFilter, number>;
  summary: Record<"all" | "creators" | "businesses" | "team" | "creators_verified" | "businesses_approved" | "back_in_7_days", number>;
  states: string[];
  counts: { real: number; test: number; orphaned: number };
  orphans: PlatformUser[];
}

/**
 * Same shape as the one in components/dashboard/blocked-accounts-panel.tsx.
 * "3h ago" is what you want when scanning a tester round; an absolute date
 * only helps once it's old enough to stop mattering.
 */
function timeAgo(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(ms / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

const ROLES: { value: RoleFilter; label: string }[] = [
  { value: "all", label: "Everyone" },
  { value: "influencer", label: "Creators" },
  { value: "business_owner", label: "Businesses" },
  { value: "admin", label: "Team" },
];

const FILTERS = [
  { key: "status", label: "Status", options: [["all", "Any status"], ["verified", "Verified or approved"], ["waiting", "Waiting for review"], ["none", "Not started"], ["rejected", "Rejected"]] },
  { key: "joined", label: "Joined", options: [["all", "Joined any time"], ["today", "Joined today"], ["7", "Joined in last 7 days"], ["30", "Joined in last 30 days"]] },
  { key: "seen", label: "Last seen", options: [["all", "Seen any time"], ["today", "Seen today"], ["7", "Seen in last 7 days"], ["away7", "Away 7 days or more"], ["away30", "Away 30 days or more"], ["never", "Never seen"]] },
] as const;

/** Date over time, in India time. */
function When({ at, ago }: { at: string; ago?: boolean }) {
  // After a month timeAgo() gives the date, which is already here.
  const since = ago ? timeAgo(at) : "";
  const lead = /(ago|now)$/.test(since) ? since : null;
  return (
    <span className="block whitespace-nowrap">
      {lead && <span className="block font-semibold text-content">{lead}</span>}
      <span className={lead ? "block text-xs text-content-muted" : "block text-content-soft"}>{dateOnly(at)}</span>
      <span className="block text-xs text-content-muted">{timeOnly(at)}</span>
    </span>
  );
}

const roleMeta = (role: string) => {
  if (role === "business_owner") return { label: "Business", variant: "brand" as const };
  if (role === "influencer") return { label: "Creator", variant: "info" as const };
  return { label: "Admin", variant: "neutral" as const };
};

export default function AdminUsersPage() {
  const peek = usePeek();
  const [filters, setFilters] = useState<UserFilters>(NO_FILTERS);
  // Opened from a report: /dashboard/admin/users?role=influencer&state=Kerala
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (!q.has("role") && !q.has("state")) return;
    const { role, state } = readUsersQuery(q);
    setFilters((f) => ({ ...f, role, state }));
  }, []);
  const [kind, setKind] = useState<UserKind>("real");
  const [page, setPage] = useState(1);
  const change = (next: UserFilters) => {
    setFilters(next);
    setPage(1);
  };
  const setFilter = (part: Partial<UserFilters>) => change({ ...filters, ...part });
  // One question when the typing stops, not one for each letter.
  const [search, setSearch] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setSearch(filters.search), 300);
    return () => clearTimeout(t);
  }, [filters.search]);
  const { data, error, loading, refreshing, reload } = useAdminData<UsersPage>(usersPath(kind, { ...filters, search }, page), { keep: true, save: !search.trim() });
  const users = data?.users ?? [];
  const orphans = data?.orphans ?? [];
  const orphanCount = data?.counts.orphaned ?? 0;
  const [deleting, setDeleting] = useState<string | null>(null);
  const [flagging, setFlagging] = useState<string | null>(null);

  /**
   * Flag or unflag a test account. A test account is hidden from every real
   * user and left out of the console's counts; test accounts still see each
   * other, so the team can keep testing whole deals.
   */
  async function setTest(u: PlatformUser, value: boolean) {
    setFlagging(u.id);
    const res = await apiFetch(`/api/admin/users/${u.id}`, {
      method: "PATCH",
      body: JSON.stringify({ is_test_user: value }),
    });
    setFlagging(null);
    if (!res.ok) {
      toast.error(res.error || "Could not change this account.");
      return;
    }
    adminDataChanged();
    toast.success(value ? `${u.name || u.email} is now a test account` : `${u.name || u.email} is a real user again`);
  }

  async function deleteUser(u: PlatformUser) {
    const label = u.email || u.name || u.id;
    if (
      !window.confirm(
        `Permanently delete ${label}?\n\nThis removes the account and everything it owns — projects, requests, messages, portfolio. Documents they issued are kept but un-linked. This cannot be undone.`,
      )
    ) {
      return;
    }
    setDeleting(u.id);
    const res = await apiFetch(`/api/admin/users/${u.id}`, { method: "DELETE" });
    setDeleting(null);
    if (!res.ok) {
      toast.error(res.error || "Could not delete this user.");
      return;
    }
    toast.success(`Deleted ${label}`);
    adminDataChanged();
  }

  const realCount = data?.counts.real ?? 0;
  const testCount = data?.counts.test ?? 0;
  const summary = data?.summary;
  const total = data?.total ?? 0;
  const pages = Math.max(Math.ceil(total / USERS_PAGE_SIZE), 1);
  // Deleting the last person on the last page leaves nobody there.
  useEffect(() => {
    if (data && !refreshing && page > pages) setPage(pages);
  }, [data, refreshing, page, pages]);
  const filtering = JSON.stringify({ ...filters, role: "all" }) !== JSON.stringify(NO_FILTERS);

  return (
    <div className="admin-page">
      <PageHeader
        eyebrow="User management"
        title="All users"
        subtitle={`${realCount} real users · ${testCount} test${orphanCount ? ` · ${orphanCount} incomplete signup${orphanCount === 1 ? "" : "s"}` : ""}`}
        icon={<Users />}
        actions={
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          <Button variant="surface" size="sm" onClick={() => void reload()}><RefreshCw /> Refresh</Button>
          <InputGroup icon={<Search />} className="w-full sm:w-64">
            <Input
              aria-label="Search users"
              placeholder="Name, email, phone…"
              value={filters.search}
              onChange={(e) => setFilter({ search: e.target.value })}
            />
          </InputGroup>
          </div>
        }
      />

      {summary && summary.all > 0 && (
        <div className="grid gap-4 lg:grid-cols-2">
          <SectionCard eyebrow={kind === "test" ? "Test users" : "Real users"} title="Who they are">
            <MixBar
              parts={[
                { label: "Creators", value: summary.creators },
                { label: "Businesses", value: summary.businesses },
                { label: "Team", value: summary.team },
              ].filter((p) => p.label !== "Team" || p.value > 0)}
            />
          </SectionCard>
          <SectionCard eyebrow="How far they are" title="Checked accounts" bodyClassName="flex flex-col gap-5">
            <Meter label="Creators verified" value={summary.creators_verified} max={summary.creators} />
            <Meter label="Businesses approved" value={summary.businesses_approved} max={summary.businesses} />
            <Meter label="Came back in the last 7 days" value={summary.back_in_7_days} max={summary.all} />
          </SectionCard>
        </div>
      )}

      <div role="tablist" aria-label="Account type" className="inline-flex w-fit gap-1 rounded-xl border border-hairline bg-surface-muted p-1">
        {([
          ["real", "Real users", realCount],
          ["test", "Test users", testCount],
        ] as const).map(([key, label, count]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={kind === key}
            onClick={() => {
              setKind(key);
              // The other list may have nobody from this state, and so no such option.
              setFilter({ state: "all" });
            }}
            className={`rounded-lg px-3.5 py-1.5 text-sm font-semibold transition-colors ${
              kind === key ? "bg-surface text-content shadow-sm" : "text-content-muted hover:text-content"
            }`}
          >
            {label} <span className="ml-1 tabular-nums text-content-muted">{count}</span>
          </button>
        ))}
      </div>
      {kind === "test" && (
        <p className="-mt-2 text-sm text-content-soft">
          Test accounts are hidden from real users and left out of every count. They can still see each other.
        </p>
      )}

      <div className="flex flex-col gap-3">
        {/* Wider than a phone: scroll them rather than wrap. */}
        <div className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
          <SegmentedTabs
            tabs={ROLES.map((r) => ({ ...r, count: data?.roles[r.value] }))}
            value={filters.role}
            onValueChange={(role) => setFilter({ role })}
            className="w-max"
          />
        </div>
        <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
          {FILTERS.map((f) => (
            <Select key={f.key} aria-label={f.label} value={filters[f.key]} onChange={(e) => setFilter({ [f.key]: e.target.value })}>
              {f.options.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </Select>
          ))}
          <Select aria-label="State" value={filters.state} onChange={(e) => setFilter({ state: e.target.value })}>
            <option value="all">Every state</option>
            {(data?.states ?? []).map((s) => <option key={s} value={s}>{s}</option>)}
          </Select>
        </div>
        {filtering && !loading && (
          <p className="text-sm text-content-soft">
            {total} {total === 1 ? "person" : "people"} found.{" "}
            <button type="button" className="font-semibold text-brand hover:underline" onClick={() => change({ ...NO_FILTERS, role: filters.role })}>
              Clear filters
            </button>
          </p>
        )}
      </div>

      {error && (
        <div className="flex items-center gap-3 rounded-2xl border border-danger/20 bg-danger-soft px-5 py-4 text-sm font-semibold text-danger">
          <AlertTriangle className="size-5 shrink-0" />
          {error}
        </div>
      )}

      {loading ? (
        <div className="flex flex-col gap-2.5">
          {[1, 2, 3, 4, 5].map((i) => (
            <Skeleton key={i} className="h-16 w-full rounded-xl" />
          ))}
        </div>
      ) : users.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Search />}
            title="No users found"
            description={kind === "test" && testCount === 0 ? "No test accounts yet. Flag one from the Real users tab." : "Nobody matches. Try clearing a filter."}
          />
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <Table>
            <THead>
              <tr>
                <th>User</th>
                <th>Contact</th>
                <th className="hidden md:table-cell">Location</th>
                <th className="hidden sm:table-cell">Joined</th>
                <th>Last seen</th>
                <th className="w-10" />
              </tr>
            </THead>
            <TBody>
              {users.map((u) => {
                const rm = roleMeta(u.role);
                const status = u.role === "admin" ? "none" : statusOf(u);
                return (
                  <TRow
                    key={u.id}
                    interactive
                    onClick={() => peek?.(u.id)}
                  >
                    <td>
                      <div className="flex items-center gap-3">
                        <Avatar name={u.name} size="sm" square />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-sm font-bold text-content">
                              {u.name || "Unnamed"}
                            </span>
                            <Badge variant={rm.variant} size="sm">
                              {rm.label}
                            </Badge>
                            {status !== "none" && (
                              <Badge variant={status === "verified" ? "success" : status === "waiting" ? "warning" : "danger"} size="sm">
                                {status === "waiting" ? "Pending" : status === "rejected" ? "Rejected" : u.role === "influencer" ? "Verified" : "Approved"}
                              </Badge>
                            )}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td>
                      <div className="text-sm text-content"><Linked field="email" value={u.email} /></div>
                      <div className="text-xs text-content-muted">
                        {u.company_name
                          ? u.company_name
                          : u.username
                            ? `@${u.username}`
                            : "—"}
                      </div>
                    </td>
                    <td className="hidden text-sm text-content-soft md:table-cell">
                      {u.location || "—"}
                    </td>
                    <td className="hidden text-sm text-content-soft sm:table-cell">
                      <When at={u.created_at} />
                    </td>
                    <td className="text-sm">
                      {u.last_seen_at ? (
                        <When at={u.last_seen_at} ago />
                      ) : (
                        // Signed up but never came back — the one row on this
                        // page worth chasing during a tester round.
                        <span className="text-content-muted">Never</span>
                      )}
                    </td>
                    <td>
                      <div className="flex items-center justify-end gap-1">
                      {u.role !== "admin" && (
                        <button
                          type="button"
                          title={u.is_test_user ? "Mark as a real user" : "Mark as a test account"}
                          aria-label={u.is_test_user ? `Mark ${u.name || u.email} as a real user` : `Mark ${u.name || u.email} as a test account`}
                          disabled={flagging === u.id}
                          onClick={(e) => {
                            e.stopPropagation();
                            void setTest(u, !u.is_test_user);
                          }}
                          className="rounded-lg p-1.5 text-content-muted transition-colors hover:bg-surface-muted hover:text-content disabled:opacity-50"
                        >
                          {flagging === u.id ? (
                            <Loader2 className="size-4 animate-spin" />
                          ) : u.is_test_user ? (
                            <UserCheck className="size-4" />
                          ) : (
                            <FlaskConical className="size-4" />
                          )}
                        </button>
                      )}
                      <button
                        type="button"
                        aria-label={`Delete ${u.name || u.email}`}
                        disabled={deleting === u.id}
                        onClick={(e) => {
                          e.stopPropagation();
                          void deleteUser(u);
                        }}
                        className="rounded-lg p-1.5 text-content-muted transition-colors hover:bg-danger-soft hover:text-danger disabled:opacity-50"
                      >
                        {deleting === u.id ? (
                          <Loader2 className="size-4 animate-spin" />
                        ) : (
                          <Trash2 className="size-4" />
                        )}
                      </button>
                      </div>
                    </td>
                  </TRow>
                );
              })}
            </TBody>
          </Table>
          {pages > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-hairline px-5 py-3">
              <p className="text-sm tabular-nums text-content-soft">
                {(page - 1) * USERS_PAGE_SIZE + 1} to {Math.min(page * USERS_PAGE_SIZE, total)} of {total}
              </p>
              <div className="flex items-center gap-2">
                <Button variant="surface" size="sm" disabled={page <= 1 || refreshing} onClick={() => setPage(page - 1)}>Previous</Button>
                <Button variant="surface" size="sm" disabled={page >= pages || refreshing} onClick={() => setPage(page + 1)}>Next</Button>
              </div>
            </div>
          )}
        </Card>
      )}

      {/* Stalled signups — an auth user with no profile. Almost always safe to
          delete; nothing depends on them. */}
      {!loading && orphans.length > 0 && (
        <Card className="overflow-hidden border-warn/30">
          <div className="flex items-center gap-2 border-b border-hairline bg-warn-soft px-5 py-3 text-sm font-bold text-warn">
            <AlertTriangle className="size-4" />
            Incomplete signups ({orphanCount}{orphanCount > orphans.length ? `, newest ${orphans.length} shown` : ""})
            <span className="font-medium text-content-muted">
              — auth account created, profile never finished
            </span>
          </div>
          <Table>
            <THead>
              <tr>
                <th>Email</th>
                <th className="hidden sm:table-cell">Intended role</th>
                <th className="hidden md:table-cell">Created</th>
                <th>Email confirmed</th>
                <th className="w-10" />
              </tr>
            </THead>
            <TBody>
              {orphans.map((u) => (
                <TRow key={u.id}>
                  <td>
                    <div className="text-sm font-semibold text-content">{u.email}</div>
                    {u.username && (
                      <div className="text-xs text-content-muted">wanted @{u.username}</div>
                    )}
                  </td>
                  <td className="hidden text-sm text-content-soft sm:table-cell">
                    {u.role === "unknown" ? "—" : roleMeta(u.role).label}
                  </td>
                  <td className="hidden text-sm text-content-soft md:table-cell">
                    {u.created_at ? new Date(u.created_at).toLocaleDateString() : "—"}
                  </td>
                  <td className="text-sm text-content-soft">
                    {u.email_confirmed ? "Yes" : "No"}
                  </td>
                  <td>
                    <button
                      type="button"
                      aria-label={`Delete ${u.email}`}
                      disabled={deleting === u.id}
                      onClick={() => void deleteUser(u)}
                      className="rounded-lg p-1.5 text-content-muted transition-colors hover:bg-danger-soft hover:text-danger disabled:opacity-50"
                    >
                      {deleting === u.id ? (
                        <Loader2 className="size-4 animate-spin" />
                      ) : (
                        <Trash2 className="size-4" />
                      )}
                    </button>
                  </td>
                </TRow>
              ))}
            </TBody>
          </Table>
        </Card>
      )}
    </div>
  );
}
