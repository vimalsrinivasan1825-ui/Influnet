"use client";

/**
 * Admin user detail — signup info, verification, who they're connected to,
 * and their activity timeline. No message/chat content anywhere here: a
 * connection shows the other party, the project/request it runs through,
 * and its stage/budget — never what was said inside it.
 *
 * G7 (docs/operations/ADMIN_AND_OBSERVABILITY_GAPS_2026-10-06.md): tabbed so
 * data that used to live only in its own console section — payments,
 * support, reports/blocks, devices, email/OTP/broadcast logs — is visible
 * here too. Each tab's data is null (not an error) when the signed-in admin
 * lacks that section's permission, same convention as the API; a null
 * section renders nothing rather than an empty state, so a staff member
 * without, say, Payments access never sees a "no payments" tab that implies
 * there truly are none.
 */

import { Linked } from "@/components/dashboard/admin/linked";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  AlertTriangle,
  ArrowLeft,
  BadgeCheck,
  Calendar,
  BellRing,
  ExternalLink,
  FlaskConical,
  History,
  IndianRupee,
  LifeBuoy,
  Loader2,
  Mail,
  MapPin,
  Phone,
  Send,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Trash2,
  Users,
} from "lucide-react";
import { dateOnly, timeOnly } from "@/components/dashboard/admin/kit";
import { AppInstalls, type AppInstall } from "@/components/dashboard/admin/app-installs";
import { UserReviewCard } from "@/components/dashboard/admin/verification-queue";
import { AccountControls } from "@/components/dashboard/admin/account-controls";
import { alertPushText, type AlertPush } from "@/lib/alert-push-text";
import { apiFetch } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { SegmentedTabs } from "@/components/ui/tabs";
import { JourneyPanel, LifecycleCard } from "@/components/dashboard/admin/user-journey";
import type { Lifecycle } from "@/lib/admin-user-lifecycle";
import { publicProfileUrl } from "@/lib/site";
import { shortCount, socialNetwork, socialProfileUrl, type CreatorSocial } from "@influnet/core";
import { NetworkMark } from "@/components/icons/social";

interface PartyRef {
  id: string;
  name: string | null;
  role: string;
}

interface ProjectConnection {
  id: string;
  title: string;
  status: string;
  current_stage: string;
  budget: number | string | null;
  created_at: string;
  owner: PartyRef | null;
  counterparty: PartyRef | null;
}

interface RequestConnection {
  id: string;
  status: string;
  budget: number | string | null;
  created_at: string;
  updated_at: string;
  from_user: PartyRef | null;
  to_user: PartyRef | null;
}

interface ActivityEvent {
  at: string;
  kind: string;
  title: string;
  detail: string | null;
  link: string | null;
}

interface Payment {
  id: string;
  project_id: number;
  stage_key: string;
  amount: number;
  currency: string;
  status: string;
  created_at: string;
  paid_at: string | null;
}

interface Subscription {
  tier: string;
  status: string;
  current_period_end: string | null;
  grace_until: string | null;
  cancel_at_period_end: boolean;
  manual?: boolean;
  provider?: "razorpay" | "google_play" | "manual" | null;
  starts_at?: string | null;
  auto_renewing?: boolean | null;
  grant_note?: string | null;
}

interface SupportTicket {
  id: string;
  subject: string;
  category: string;
  status: string;
  priority: string;
  created_at: string;
  resolved_at: string | null;
}

interface ReportRow {
  id: string;
  reason: string;
  status: string;
  context: string | null;
  created_at: string;
  reported?: PartyRef | null;
  reporter?: PartyRef | null;
}

interface BlockRow {
  blocker_id: string;
  blocked_id: string;
  created_at: string;
  blocker?: PartyRef | null;
  blocked?: PartyRef | null;
}

interface DeviceRow {
  id: string;
  platform: string;
  app_version: string | null;
  os_version: string | null;
  permission: string;
  last_seen_at: string;
  disabled_at: string | null;
}

interface SocialClaimRow {
  id: string;
  platform: string;
  handle: string;
  status: string;
  verified_at: string | null;
  created_at: string;
}

interface EmailLogRow {
  id: string;
  template: string;
  category: string;
  status: string;
  error: string | null;
  created_at: string;
}

interface OtpLogRow {
  id: string;
  action: string;
  status: string | null;
  created_at: string;
}

interface BroadcastDeliveryRow {
  id: number;
  channel: string;
  status: string;
  skip_reason: string | null;
  sent_at: string | null;
  created_at: string;
}

interface NotificationRow {
  id: string;
  type: string;
  title: string;
  read_at: string | null;
  created_at: string;
}

interface SignInRow {
  at: string;
  action: string;
  ip_address: string | null;
}

interface UserDetail {
  id: string;
  role: string;
  email: string;
  name: string;
  phone: string | null;
  location: string | null;
  created_at: string;
  last_sign_in_at: string | null;
  last_seen_at?: string | null;
  verification_status?: string;
  verified_badge?: boolean;
  company_name?: string;
  business_industry?: string;
  approval_status?: string;
  username?: string;
  niche?: string[];
  /** Migration 212. */
  is_test_user?: boolean;
}

/** admin_user_stats (migration 205). */
interface UserStats {
  social_handles: number;
  followers: number;
  portfolio_items: number;
  profile_views: number;
  profile_views_30d: number;
  invoices: number;
  tax_invoices: number;
  requests_received: number;
  requests_sent: number;
  requests_accepted: number;
  requests_declined: number;
  requests_on_hold: number;
  requests_pending: number;
  profile_views_since: string | null;
}

interface UserPageData {
  user: UserDetail;
  /** Null when the caller lacks the Users section or migration 205 is not applied. */
  stats?: UserStats | null;
  /** Absent from an API older than this page — the card simply doesn't render. */
  lifecycle?: Lifecycle;
  projects: ProjectConnection[];
  requests: RequestConnection[];
  activity: ActivityEvent[];
  payments: Payment[] | null;
  subscription: Subscription | null;
  supportTickets: SupportTicket[] | null;
  reportsFiled: ReportRow[] | null;
  reportsAgainst: ReportRow[] | null;
  blocks: BlockRow[] | null;
  appInstalls: AppInstall[] | null;
  devices: DeviceRow[] | null;
  socialClaims: SocialClaimRow[] | null;
  /** Creators only: every handle on the profile, unverified ones included. */
  socials?: CreatorSocial[] | null;
  otpLog: OtpLogRow[] | null;
  broadcastDeliveries: BroadcastDeliveryRow[] | null;
  notifications: NotificationRow[] | null;
  alertPushes: AlertPush[] | null;
  signIns: SignInRow[];
  emailLog: EmailLogRow[] | null;
}

const roleMeta = (role: string) => {
  if (role === "business_owner") return { label: "Business", variant: "brand" as const };
  if (role === "influencer") return { label: "Creator", variant: "info" as const };
  return { label: "Admin", variant: "neutral" as const };
};

function timeAgo(iso: string | null): string {
  if (!iso) return "Never";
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

const STAGE_LABELS: Record<string, string> = {
  collaboration_started: "Started",
  project_discussion: "Discussion",
  advance_payment: "Deposit",
  content_planning: "Planning",
  content_confirmation: "Approved",
  shooting_in_progress: "Shooting",
  editing_in_progress: "Editing",
  sent_for_review: "Review",
  revisions: "Revisions",
  final_approval: "Final OK",
  final_payment: "Payment",
  project_completed: "Completed",
};

type TabKey = "journey" | "money" | "connections" | "safety" | "devices" | "signins";

/** A section the caller lacks permission for is `null`; distinguish that from a genuinely empty `[]`. */
function Section({
  title,
  icon,
  data,
  emptyLabel,
  children,
}: {
  title: string;
  icon: React.ReactNode;
  data: unknown[] | null;
  emptyLabel: string;
  children: React.ReactNode;
}) {
  if (data === null) return null;
  return (
    <Card className="flex flex-col gap-3 p-5">
      <h2 className="flex items-center gap-2 text-sm font-bold text-content">{icon} {title}</h2>
      {data.length === 0 ? (
        <EmptyState icon={<>{icon}</>} title="Nothing here" description={emptyLabel} />
      ) : (
        children
      )}
    </Card>
  );
}

const BACK_TO = {
  users: { href: "/dashboard/admin/users", label: "All users" },
  customers: { href: "/dashboard/admin/customers", label: "Customer tracking" },
  "customers-stats": { href: "/dashboard/admin/customers?view=stats", label: "Customer tracking" },
};

export default function AdminUserDetailPage() {
  const params = useParams();
  const router = useRouter();
  const id = params.id as string;

  const [data, setData] = useState<UserPageData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [tab, setTab] = useState<TabKey>("journey");

  // Back goes to the list this page was opened from. Read after mount, like the
  // tab on Customer tracking, so the server and first render agree.
  const [back, setBack] = useState(BACK_TO.users);
  useEffect(() => {
    const from = new URLSearchParams(window.location.search).get("from") ?? "";
    if (Object.hasOwn(BACK_TO, from)) setBack(BACK_TO[from as keyof typeof BACK_TO]);
  }, []);

  const user = data?.user ?? null;

  async function deleteUser() {
    if (!user) return;
    const label = user.email || user.name || id;
    if (
      !window.confirm(
        `Permanently delete ${label}?\n\nRemoves the account and everything it owns — projects, requests, messages, portfolio. Documents they issued are kept but un-linked. This cannot be undone.`,
      )
    ) {
      return;
    }
    setDeleting(true);
    const res = await apiFetch(`/api/admin/users/${id}`, { method: "DELETE" });
    setDeleting(false);
    if (!res.ok) {
      toast.error(res.error || "Could not delete this user.");
      return;
    }
    toast.success(`Deleted ${label}`);
    router.push(back.href);
  }

  async function load() {
    try {
      const res = await apiFetch<UserPageData>(`/api/admin/users/${id}`);
      if (!res.ok || !res.data) throw new Error(res.error || "Failed to load user");
      setData(res.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load user");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const [flagging, setFlagging] = useState(false);
  /** Test account flag (migration 212): hidden from real users, out of every count. */
  async function toggleTest() {
    if (!data) return;
    const next = !data.user.is_test_user;
    setFlagging(true);
    const res = await apiFetch(`/api/admin/users/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ is_test_user: next }),
    });
    setFlagging(false);
    if (!res.ok) {
      toast.error(res.error || "Could not change this account.");
      return;
    }
    setData({ ...data, user: { ...data.user, is_test_user: next } });
    toast.success(next ? "Marked as a test account" : "Marked as a real user");
  }

  if (loading) {
    return (
      <div className="admin-page">
        <Skeleton className="h-8 w-40" />
        <Skeleton className="h-28 w-full rounded-2xl" />
        <Skeleton className="h-64 w-full rounded-2xl" />
      </div>
    );
  }

  if (error || !user || !data) {
    return (
      <div className="mx-auto max-w-4xl p-4 sm:p-6">
        <div className="flex items-center gap-3 rounded-2xl border border-danger/20 bg-danger-soft px-5 py-4 text-sm font-semibold text-danger">
          <AlertTriangle className="size-5 shrink-0" />
          {error || "User not found"}
        </div>
      </div>
    );
  }

  const rm = roleMeta(user.role);
  const pending = user.role === "business_owner" && user.approval_status === "pending_review";

  const tabs: { value: TabKey; label: string }[] = [
    { value: "journey", label: "Journey" },
    { value: "connections", label: "Projects & requests" },
    { value: "money", label: "Money" },
    { value: "safety", label: "Support & safety" },
    { value: "devices", label: "Devices & comms" },
    { value: "signins", label: "Sign-ins" },
  ];

  return (
    <div className="admin-page">
      <Link
        href={back.href}
        className="flex w-fit items-center gap-1.5 text-sm font-semibold text-content-soft hover:text-content"
      >
        <ArrowLeft className="size-4" /> {back.label}
      </Link>

      <Card className="flex flex-col gap-4 p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <Avatar name={user.name} size="lg" square />
            <div>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-lg font-bold text-content">{user.name || "Unnamed"}</span>
                <Badge variant={rm.variant} size="sm">{rm.label}</Badge>
                {user.verified_badge && (
                  <Badge variant="info" size="sm">
                    <BadgeCheck className="size-3" /> Verified
                  </Badge>
                )}
                {pending && <Badge variant="warning" size="sm">Pending approval</Badge>}
                {user.is_test_user && (
                  <Badge variant="warning" size="sm">
                    <FlaskConical className="size-3" /> Test account
                  </Badge>
                )}
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-sm text-content-soft">
                <span>{user.company_name || (user.username ? `@${user.username}` : "—")}</span>
                {user.username && (
                  <a
                    href={publicProfileUrl(user.username)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-semibold text-brand hover:underline"
                  >
                    {publicProfileUrl(user.username).replace(/^https?:\/\//, "")}
                    <ExternalLink className="size-3" />
                  </a>
                )}
              </div>
            </div>
          </div>
          {user.role !== "admin" && (
            <div className="flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" onClick={toggleTest} disabled={flagging}>
              {flagging ? <Loader2 className="size-4 animate-spin" /> : <FlaskConical className="size-4" />}
              {user.is_test_user ? "Mark as real user" : "Mark as test account"}
            </Button>
            <Button variant="destructive" size="sm" onClick={deleteUser} disabled={deleting}>
              {deleting ? <Loader2 className="size-4 animate-spin" /> : <Trash2 className="size-4" />}
              Delete user
            </Button>
            </div>
          )}
        </div>

        {/* Sized by content, not equal columns: a long email used to run over the phone number. */}
        <div className="flex flex-wrap gap-x-6 gap-y-2 border-t border-hairline pt-4 text-sm">
          <div className="flex min-w-0 items-center gap-1.5 text-content-soft"><Mail className="size-3.5 shrink-0" /> <span className="min-w-0 [overflow-wrap:anywhere]"><Linked field="email" value={user.email} /></span></div>
          <div className="flex items-center gap-1.5 whitespace-nowrap text-content-soft"><Phone className="size-3.5 shrink-0" /> <Linked field="phone" value={user.phone} /></div>
          <div className="flex min-w-0 items-center gap-1.5 text-content-soft"><MapPin className="size-3.5 shrink-0" /> <span className="min-w-0 [overflow-wrap:anywhere]">{user.location || "—"}</span></div>
          <div className="flex items-center gap-1.5 whitespace-nowrap text-content-soft"><Calendar className="size-3.5 shrink-0" /> Joined {dateOnly(user.created_at)}, {timeOnly(user.created_at)}</div>
        </div>
        <div className="text-xs text-content-muted">
          Last seen: {user.last_seen_at ? `${dateOnly(user.last_seen_at)}, ${timeOnly(user.last_seen_at)} (${timeAgo(user.last_seen_at)})` : "Never"}
          {user.verification_status && ` · Verification: ${user.verification_status}`}
        </div>
      </Card>

      {user.role !== "admin" && <UserReviewCard userId={id} businessPending={pending} onDecided={() => void load()} />}

      {(user.role === "influencer" || user.role === "business_owner") && (
        <AccountControls
          userId={id}
          role={user.role}
          status={user.role === "business_owner" ? user.approval_status : user.verification_status}
          onChanged={() => void load()}
        />
      )}

      {data.stats && <StatsCard stats={data.stats} role={user.role} socials={data.socials ?? []} />}

      {data.lifecycle && <LifecycleCard lifecycle={data.lifecycle} />}

      {/* Six tabs overflow a phone; scroll them rather than wrap. */}
      <div className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
        <SegmentedTabs tabs={tabs} value={tab} onValueChange={setTab} className="w-max" />
      </div>

      {tab === "journey" && <JourneyPanel userId={id} fallback={data.activity} />}
      {tab === "signins" && <OverviewTab data={data} />}
      {tab === "money" && <MoneyTab data={data} onChanged={load} />}
      {tab === "connections" && <ConnectionsTab data={data} selfId={id} />}
      {tab === "safety" && <SafetyTab data={data} />}
      {tab === "devices" && <DevicesTab data={data} />}
    </div>
  );
}

/** The numbers Customer tracking shows in its Statistics view, for one person. */
function StatsCard({ stats, role, socials }: { stats: UserStats; role: string; socials: CreatorSocial[] }) {
  const [showSocials, setShowSocials] = useState(true);
  const creator = role === "influencer";
  const n = (v: number | null | undefined) => (Number(v) || 0).toLocaleString("en-IN");
  const tiles: { label: string; value: string; hint?: string; onClick?: () => void }[] = [
    ...(creator
      ? [
          {
            label: "Social handles",
            value: n(stats.social_handles),
            ...(socials.length > 0
              ? { hint: showSocials ? "Hide accounts" : "Show accounts", onClick: () => setShowSocials((v) => !v) }
              : {}),
          },
          { label: "Total followers", value: n(stats.followers) },
          { label: "Portfolio items", value: n(stats.portfolio_items) },
          {
            label: "Profile views",
            value: n(stats.profile_views),
            hint: `${n(stats.profile_views_30d)} in 30 days`,
          },
        ]
      : []),
    { label: creator ? "Requests received" : "Requests sent", value: n(creator ? stats.requests_received : stats.requests_sent) },
    { label: "Accepted", value: n(stats.requests_accepted) },
    { label: "Rejected", value: n(stats.requests_declined) },
    { label: "On hold", value: n(stats.requests_on_hold) },
    { label: "Awaiting reply", value: n(stats.requests_pending) },
    { label: "Invoices generated", value: n(stats.invoices), hint: `${n(stats.tax_invoices)} tax invoices` },
  ];
  return (
    <Card className="flex flex-col gap-3 p-5">
      <div className="text-xs font-semibold uppercase tracking-wide text-content-muted">Statistics</div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        {tiles.map((t) => {
          const body = (
            <>
              <div className="text-[11px] text-content-muted">{t.label}</div>
              <div className="text-sm font-bold tabular-nums text-content">{t.value}</div>
              {t.hint && <div className={`text-[11px] ${t.onClick ? "font-semibold text-brand" : "text-content-muted"}`}>{t.hint}</div>}
            </>
          );
          return t.onClick ? (
            <button
              key={t.label}
              type="button"
              onClick={t.onClick}
              aria-expanded={showSocials}
              className="rounded-lg border border-hairline px-3 py-2 text-left transition-colors hover:bg-surface-muted"
            >
              {body}
            </button>
          ) : (
            <div key={t.label} className="rounded-lg border border-hairline px-3 py-2">{body}</div>
          );
        })}
      </div>
      {showSocials && (
        <ul className="flex flex-col divide-y divide-hairline rounded-lg border border-hairline">
          {socials.map((s) => {
            const url = socialProfileUrl(s.platform, s.handle);
            const row = (
              <>
                <NetworkMark network={s.platform} size={18} />
                <span className="min-w-0 flex-1 truncate text-content">
                  <span className="font-semibold">{socialNetwork(s.platform)?.label ?? s.platform}</span> · {s.handle}
                </span>
                {s.followers != null && <span className="shrink-0 text-xs tabular-nums text-content-muted">{shortCount(s.followers)} followers</span>}
                <Badge variant={s.verified ? "info" : "warning"} size="sm">{s.verified ? "Verified" : "Not verified"}</Badge>
              </>
            );
            return (
              <li key={s.platform}>
                {url ? (
                  <a href={url} target="_blank" rel="noopener noreferrer" className="flex items-center gap-3 px-3 py-2.5 text-sm hover:bg-surface-muted">
                    {row}
                    <ExternalLink className="size-3.5 shrink-0 text-content-muted" />
                  </a>
                ) : (
                  <div className="flex items-center gap-3 px-3 py-2.5 text-sm">{row}</div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {creator && (
        <div className="text-[11px] text-content-muted">
          Profile views count one per visitor per day
          {stats.profile_views_since
            ? `, recorded since ${new Date(stats.profile_views_since).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}`
            : ", recorded from this release on"}
          .
        </div>
      )}
    </Card>
  );
}

function OverviewTab({ data }: { data: UserPageData }) {
  return (
    <Section
      title="Sign-ins"
      icon={<History className="size-4" />}
      data={data.signIns}
      emptyLabel="No recorded sign-in activity yet."
    >
      <div className="flex flex-col divide-y divide-hairline">
        {data.signIns.map((s, i) => (
          <div key={i} className="flex items-center justify-between gap-3 py-2.5">
            <span className="text-sm font-semibold text-content">{s.action}</span>
            <span className="text-xs text-content-muted">
              {timeAgo(s.at)}{s.ip_address ? ` · ${s.ip_address}` : ""}
            </span>
          </div>
        ))}
      </div>
    </Section>
  );
}

function MoneyTab({ data, onChanged }: { data: UserPageData; onChanged: () => Promise<void> | void }) {
  return (
    <>
      <SubscriptionPanel data={data} onChanged={onChanged} />

      <Section
        title="Payments"
        icon={<IndianRupee className="size-4" />}
        data={data.payments}
        emptyLabel="No payments across this person's projects."
      >
        <div className="flex flex-col divide-y divide-hairline">
          {(data.payments || []).map((p) => (
            <div key={p.id} className="flex items-center justify-between gap-3 py-2.5">
              <div>
                <div className="text-sm font-semibold text-content">{STAGE_LABELS[p.stage_key] || p.stage_key}</div>
                <div className="text-xs text-content-muted">Project #{p.project_id} · {timeAgo(p.paid_at || p.created_at)}</div>
              </div>
              <div className="flex items-center gap-2">
                <Badge variant={p.status === "paid" ? "info" : p.status === "refunded" || p.status === "duplicate" ? "warning" : p.status === "failed" ? "danger" : "neutral"} size="sm">
                  {p.status}
                </Badge>
                <span className="text-xs font-semibold text-content-soft">
                  {p.currency} {(p.amount / 100).toLocaleString()}
                </span>
              </div>
            </div>
          ))}
        </div>
      </Section>
    </>
  );
}

function ConnectionsTab({ data, selfId }: { data: UserPageData; selfId: string }) {
  // The pair of tables merged and sorted newest-first — "who they're
  // connected to" regardless of whether it's a pending ask or a live deal.
  const connections = [
    ...data.projects.map((p) => {
      const other = p.owner?.id === selfId ? p.counterparty : p.owner;
      return {
        key: `project-${p.id}`,
        other,
        kind: "project" as const,
        label: p.title,
        status: p.status,
        stage: STAGE_LABELS[p.current_stage] || p.current_stage,
        budget: p.budget,
        at: p.created_at,
        href: `/dashboard/admin/projects/${p.id}`,
      };
    }),
    ...data.requests.map((r) => {
      const other = r.from_user?.id === selfId ? r.to_user : r.from_user;
      return {
        key: `request-${r.id}`,
        other,
        kind: "request" as const,
        label: r.from_user?.id === selfId ? "Sent a request" : "Received a request",
        status: r.status,
        stage: null as string | null,
        budget: r.budget,
        at: r.updated_at || r.created_at,
        href: other ? `/dashboard/admin/users/${other.id}` : undefined,
      };
    }),
  ].sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());

  return (
    <Card className="flex flex-col gap-3 p-5">
      <h2 className="flex items-center gap-2 text-sm font-bold text-content"><Users className="size-4" /> Connected with</h2>
      {connections.length === 0 ? (
        <EmptyState icon={<Users />} title="No connections yet" description="No requests or projects involving this user." />
      ) : (
        <div className="flex flex-col divide-y divide-hairline">
          {connections.map((c) => {
            const row = (
              <div className="flex items-center justify-between gap-3 py-2.5">
                <div className="flex min-w-0 items-center gap-2.5">
                  <Avatar name={c.other?.name || "Deleted account"} size="sm" square />
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold text-content">
                      {c.other?.name || (c.other == null ? "Deleted account" : "Unknown user")}
                    </div>
                    <div className="text-xs text-content-muted">{c.label}</div>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {c.stage && <Badge variant="brand" size="sm">{c.stage}</Badge>}
                  <Badge variant={c.status === "accepted" || c.status === "active" ? "info" : c.status === "declined" || c.status === "cancelled" ? "neutral" : "warning"} size="sm">
                    {c.status}
                  </Badge>
                  {c.budget != null && c.budget !== "" && (
                    <span className="text-xs font-semibold text-content-soft">₹{Number(c.budget).toLocaleString()}</span>
                  )}
                </div>
              </div>
            );
            return c.href ? (
              <Link key={c.key} href={c.href} className="-mx-2 rounded-lg px-2 hover:bg-surface-muted">
                {row}
              </Link>
            ) : (
              <div key={c.key}>{row}</div>
            );
          })}
        </div>
      )}
    </Card>
  );
}

function SafetyTab({ data }: { data: UserPageData }) {
  return (
    <>
      <Section
        title="Support tickets"
        icon={<LifeBuoy className="size-4" />}
        data={data.supportTickets}
        emptyLabel="No support tickets from this person."
      >
        <div className="flex flex-col divide-y divide-hairline">
          {(data.supportTickets || []).map((t) => (
            <div key={t.id} className="flex items-center justify-between gap-3 py-2.5">
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold text-content">{t.subject}</div>
                <div className="text-xs text-content-muted">{t.category} · {timeAgo(t.created_at)}</div>
              </div>
              <Badge variant={t.status === "resolved" || t.status === "closed" ? "neutral" : "warning"} size="sm">
                {t.status}
              </Badge>
            </div>
          ))}
        </div>
      </Section>

      <Section
        title="Reports filed by this person"
        icon={<ShieldAlert className="size-4" />}
        data={data.reportsFiled}
        emptyLabel="Hasn't reported anyone."
      >
        <div className="flex flex-col divide-y divide-hairline">
          {(data.reportsFiled || []).map((r) => (
            <div key={r.id} className="flex items-center justify-between gap-3 py-2.5">
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold text-content">{r.reason}</div>
                <div className="text-xs text-content-muted">Against {r.reported?.name || "a deleted account"} · {timeAgo(r.created_at)}</div>
              </div>
              <Badge variant="neutral" size="sm">{r.status}</Badge>
            </div>
          ))}
        </div>
      </Section>

      <Section
        title="Reports filed against this person"
        icon={<ShieldAlert className="size-4" />}
        data={data.reportsAgainst}
        emptyLabel="No reports against this person."
      >
        <div className="flex flex-col divide-y divide-hairline">
          {(data.reportsAgainst || []).map((r) => (
            <div key={r.id} className="flex items-center justify-between gap-3 py-2.5">
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold text-content">{r.reason}</div>
                <div className="text-xs text-content-muted">By {r.reporter?.name || "a deleted account"} · {timeAgo(r.created_at)}</div>
              </div>
              <Badge variant={r.status === "actioned" ? "danger" : "warning"} size="sm">{r.status}</Badge>
            </div>
          ))}
        </div>
      </Section>

      <Section
        title="Blocks"
        icon={<ShieldAlert className="size-4" />}
        data={data.blocks}
        emptyLabel="Not blocked by anyone, and hasn't blocked anyone."
      >
        <div className="flex flex-col divide-y divide-hairline">
          {(data.blocks || []).map((b) => (
            <div key={`${b.blocker_id}-${b.blocked_id}`} className="flex items-center justify-between gap-3 py-2.5 text-sm">
              <span className="text-content">{b.blocker?.name || "Someone"} blocked {b.blocked?.name || "someone"}</span>
              <span className="text-xs text-content-muted">{timeAgo(b.created_at)}</span>
            </div>
          ))}
        </div>
      </Section>
    </>
  );
}

function DevicesTab({ data }: { data: UserPageData }) {
  return (
    <>
      <Section
        title="App on their phone"
        icon={<Smartphone className="size-4" />}
        data={data.appInstalls ?? null}
        emptyLabel="Not signed in to the app on any phone."
      >
        <AppInstalls installs={data.appInstalls ?? []} />
      </Section>

      <Section
        title="Notifications on their phone"
        icon={<BellRing className="size-4" />}
        data={data.devices}
        emptyLabel="No phone has allowed notifications."
      >
        <div className="flex flex-col divide-y divide-hairline">
          {(data.devices || []).map((d) => (
            <div key={d.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
              <div>
                <div className="font-semibold text-content">{d.platform} · {d.app_version || "unknown version"}</div>
                <div className="text-xs text-content-muted">{d.os_version || "—"} · last seen {timeAgo(d.last_seen_at)}</div>
              </div>
              <Badge variant={d.disabled_at ? "neutral" : d.permission === "granted" ? "info" : "warning"} size="sm">
                {d.disabled_at ? "disabled" : d.permission}
              </Badge>
            </div>
          ))}
        </div>
      </Section>

      <Section
        title="Social verification"
        icon={<ShieldCheck className="size-4" />}
        data={data.socialClaims}
        emptyLabel="No social ownership claims."
      >
        <div className="flex flex-col divide-y divide-hairline">
          {(data.socialClaims || []).map((s) => (
            <div key={s.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
              <span className="text-content">{s.platform} · @{s.handle}</span>
              <div className="flex items-center gap-2">
                <Badge variant={s.status === "verified" ? "info" : s.status === "expired" || s.status === "revoked" ? "neutral" : "warning"} size="sm">
                  {s.status}
                </Badge>
                <span className="text-xs text-content-muted">{timeAgo(s.verified_at || s.created_at)}</span>
              </div>
            </div>
          ))}
        </div>
      </Section>

      <Section
        title="Emails sent"
        icon={<Mail className="size-4" />}
        data={data.emailLog}
        emptyLabel="No emails sent to this address."
      >
        <div className="flex flex-col divide-y divide-hairline">
          {(data.emailLog || []).map((e) => (
            <div key={e.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
              <div>
                <div className="font-semibold text-content">{e.template}</div>
                <div className="text-xs text-content-muted">{e.category} · {timeAgo(e.created_at)}</div>
              </div>
              <Badge variant={e.status === "sent" || e.status === "delivered" ? "info" : "danger"} size="sm">{e.status}</Badge>
            </div>
          ))}
        </div>
      </Section>

      <Section
        title="OTP attempts"
        icon={<Send className="size-4" />}
        data={data.otpLog}
        emptyLabel="No phone verification attempts."
      >
        <div className="flex flex-col divide-y divide-hairline">
          {(data.otpLog || []).map((o) => (
            <div key={o.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
              <span className="text-content">{o.action}</span>
              <span className="text-xs text-content-muted">{o.status || "—"} · {timeAgo(o.created_at)}</span>
            </div>
          ))}
        </div>
      </Section>

      <Section
        title="Broadcast deliveries"
        icon={<BellRing className="size-4" />}
        data={data.broadcastDeliveries}
        emptyLabel="No broadcasts delivered to this person."
      >
        <div className="flex flex-col divide-y divide-hairline">
          {(data.broadcastDeliveries || []).map((b) => (
            <div key={b.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
              <span className="text-content">{b.channel}</span>
              <span className="text-xs text-content-muted">
                {b.status}{b.skip_reason ? ` (${b.skip_reason})` : ""} · {timeAgo(b.sent_at || b.created_at)}
              </span>
            </div>
          ))}
        </div>
      </Section>

      <Section
        title="Notifications"
        icon={<BellRing className="size-4" />}
        data={data.notifications}
        emptyLabel="No notifications."
      >
        <div className="flex flex-col divide-y divide-hairline">
          {(data.notifications || []).map((n) => (
            <div key={n.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
              <span className="truncate text-content">{n.title}</span>
              <span className="shrink-0 text-right text-xs text-content-muted">
                <span className="block">{n.read_at ? "read" : "unread"} · {timeAgo(n.created_at)}</span>
                {n.type !== "nudge" && n.type !== "announcement" && n.type !== "profile_view" && (
                  <span className="block">{alertPushText(data.alertPushes?.find((p) => p.notification_id === n.id))}</span>
                )}
              </span>
            </div>
          ))}
        </div>
      </Section>
    </>
  );
}

const PROVIDER_LABEL: Record<string, string> = {
  google_play: "Autopay · Google Play",
  razorpay: "Autopay · Razorpay",
  manual: "Manual (given by the team)",
};

const DURATIONS = [1, 3, 6, 12] as const;

function addMonths(d: Date, months: number): Date {
  const out = new Date(d);
  out.setMonth(out.getMonth() + months);
  return out;
}

/**
 * Pro on this account: how it is paid, until when, and the team's controls.
 * Give Pro for a duration, extend a manual plan, or end it now. An autopay
 * plan (Google Play or Razorpay) is shown but never overwritten from here:
 * the store owns it.
 */
function SubscriptionPanel({ data, onChanged }: { data: UserPageData; onChanged: () => Promise<void> | void }) {
  const sub = data.subscription;
  const creator = data.user.role === "influencer";
  const [now] = useState(() => Date.now());
  const end = sub?.current_period_end ? new Date(sub.current_period_end) : null;
  const live = !!sub && sub.tier === "pro" && ["active", "authenticated"].includes(sub.status) && !!end && end.getTime() > now;
  const provider = sub?.provider ?? (sub?.manual ? "manual" : null);
  const autopayLive = live && provider !== "manual" && !sub?.manual;

  const [months, setMonths] = useState<number | "custom">(1);
  const [startsOn, setStartsOn] = useState(() => new Date().toISOString().slice(0, 10));
  const [endsOn, setEndsOn] = useState(() => addMonths(new Date(), 1).toISOString().slice(0, 10));
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  async function grant(extend: boolean) {
    let starts: Date;
    let ends: Date;
    if (extend && live && end) {
      starts = sub?.starts_at ? new Date(sub.starts_at) : new Date();
      ends = months === "custom" ? new Date(`${endsOn}T23:59:59`) : addMonths(end, months);
    } else {
      starts = new Date(`${startsOn}T00:00:00`);
      ends = months === "custom" ? new Date(`${endsOn}T23:59:59`) : addMonths(starts, months);
    }
    if (ends.getTime() <= starts.getTime()) {
      toast.error("The end date must be after the start date.");
      return;
    }
    setBusy(true);
    const res = await apiFetch("/api/admin/subscriptions", {
      method: "POST",
      body: JSON.stringify({
        user_id: data.user.id,
        starts_at: starts.toISOString(),
        ends_at: ends.toISOString(),
        note: note.trim() || undefined,
      }),
    });
    setBusy(false);
    if (!res.ok) {
      toast.error(res.error || "Could not give Pro.");
      return;
    }
    toast.success(`Pro until ${ends.toLocaleDateString()}`);
    setNote("");
    await onChanged();
  }

  async function endNow() {
    if (!window.confirm("End this Pro plan now? The account goes back to Free straight away.")) return;
    setBusy(true);
    const res = await apiFetch("/api/admin/subscriptions", {
      method: "DELETE",
      body: JSON.stringify({ user_id: data.user.id }),
    });
    setBusy(false);
    if (!res.ok) {
      toast.error(res.error || "Could not end the plan.");
      return;
    }
    toast.success("Pro ended");
    await onChanged();
  }

  if (!creator) {
    return (
      <Card className="flex flex-col gap-2 p-5">
        <h2 className="flex items-center gap-2 text-sm font-bold text-content"><IndianRupee className="size-4" /> Pro subscription</h2>
        <p className="text-sm text-content-soft">Pro is for creator accounts. Businesses are not billed.</p>
      </Card>
    );
  }

  return (
    <Card className="flex flex-col gap-4 p-5">
      <h2 className="flex items-center gap-2 text-sm font-bold text-content"><IndianRupee className="size-4" /> Pro subscription</h2>

      <div className="flex flex-wrap items-center gap-2 text-sm">
        {live ? (
          <Badge variant="info" size="sm">Pro · active</Badge>
        ) : (
          <Badge variant="neutral" size="sm">{sub && sub.tier === "pro" ? `Pro · ${sub.status}` : "Free"}</Badge>
        )}
        {provider && <Badge variant="neutral" size="sm">{PROVIDER_LABEL[provider] ?? provider}</Badge>}
        {end && (
          <span className="text-content-soft">
            {live ? (sub?.auto_renewing ? "Renews" : "Ends") : "Ended"} {end.toLocaleDateString()}
            {live && ` · ${Math.max(0, Math.ceil((end.getTime() - now) / 86_400_000))} days left`}
          </span>
        )}
        {sub?.starts_at && sub.manual && (
          <span className="text-content-soft">from {new Date(sub.starts_at).toLocaleDateString()}</span>
        )}
        {live && sub?.cancel_at_period_end && provider !== "manual" && (
          <Badge variant="warning" size="sm">Autopay turned off</Badge>
        )}
        {sub?.grace_until && <span className="text-content-soft">Grace until {new Date(sub.grace_until).toLocaleDateString()}</span>}
      </div>
      {sub?.grant_note && <p className="text-xs text-content-muted">Note: {sub.grant_note}</p>}

      {autopayLive ? (
        <p className="text-sm text-content-soft">
          This account pays automatically through {provider === "google_play" ? "Google Play" : "Razorpay"}. The store
          renews or cancels it; it cannot be changed here.
        </p>
      ) : (
        <div className="flex flex-col gap-3 border-t border-hairline pt-4">
          <div className="text-xs font-semibold uppercase tracking-wide text-content-muted">
            {live ? "Extend or change" : "Give Pro"}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {DURATIONS.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMonths(m)}
                className={`rounded-lg border px-3 py-1.5 text-sm font-semibold transition-colors ${
                  months === m ? "border-brand bg-brand/10 text-content" : "border-hairline text-content-soft hover:text-content"
                }`}
              >
                {m === 12 ? "1 year" : `${m} month${m === 1 ? "" : "s"}`}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setMonths("custom")}
              className={`rounded-lg border px-3 py-1.5 text-sm font-semibold transition-colors ${
                months === "custom" ? "border-brand bg-brand/10 text-content" : "border-hairline text-content-soft hover:text-content"
              }`}
            >
              Pick dates
            </button>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            {!live && (
              <label className="flex flex-col gap-1 text-xs font-semibold text-content-soft">
                Starts
                <input
                  type="date"
                  value={startsOn}
                  onChange={(e) => setStartsOn(e.target.value)}
                  className="rounded-lg border border-hairline bg-surface px-3 py-2 text-sm text-content"
                />
              </label>
            )}
            {months === "custom" && (
              <label className="flex flex-col gap-1 text-xs font-semibold text-content-soft">
                Ends
                <input
                  type="date"
                  value={endsOn}
                  onChange={(e) => setEndsOn(e.target.value)}
                  className="rounded-lg border border-hairline bg-surface px-3 py-2 text-sm text-content"
                />
              </label>
            )}
            <label className="flex flex-col gap-1 text-xs font-semibold text-content-soft sm:col-span-1">
              Note (optional)
              <input
                type="text"
                value={note}
                maxLength={500}
                placeholder="e.g. Paid ₹999 by UPI"
                onChange={(e) => setNote(e.target.value)}
                className="rounded-lg border border-hairline bg-surface px-3 py-2 text-sm text-content"
              />
            </label>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => grant(live)} disabled={busy}>
              {busy ? <Loader2 className="size-4 animate-spin" /> : null}
              {live ? (months === "custom" ? "Change end date" : `Add ${months === 12 ? "1 year" : `${months} month${months === 1 ? "" : "s"}`}`) : "Give Pro"}
            </Button>
            {live && sub?.manual && (
              <Button size="sm" variant="destructive" onClick={endNow} disabled={busy}>
                End now
              </Button>
            )}
          </div>
        </div>
      )}
    </Card>
  );
}
