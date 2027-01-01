"use client";

import { useEffect, useState } from "react";
import { BadgeCheck, Building2, CheckCircle2, HelpCircle, Loader2, RefreshCw, Search, Send, X } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { apiFetch } from "@/lib/api-client";
import { allows } from "@/lib/admin-access";
import { adminDataChanged, useAdminData } from "@/lib/admin-store";
import { useAdminAccess } from "@/lib/hooks/use-admin-tier";
import { ago, ErrorBanner, nf } from "@/components/dashboard/admin/kit";
import { askForMissing, BusinessAnswer, BusinessProofs, DueBadge, type TeamCheck } from "@/components/dashboard/admin/business-proof";
import { LinkChecks } from "@/components/dashboard/admin/link-checks";
import { Linked } from "@/components/dashboard/admin/linked";
import { usePeek } from "@/components/dashboard/admin/person-peek";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { AccountControls } from "@/components/dashboard/admin/account-controls";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input, InputGroup } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { SegmentedTabs } from "@/components/ui/tabs";

type Tab = "businesses" | "unsent" | "creators" | "unasked" | "decided" | "links";
type Decision = "approve" | "reject" | "info";

interface Person {
  id: string;
  kind: "business" | "creator";
  title: string;
  name: string | null;
  status: string;
  since: string;
  facts: [label: string, field: string, value: string | null | undefined][];
  /** A creator can only be verified once their handle is proven theirs. */
  blocked?: boolean;
  note?: string | null;
  /** A business only: what it sent (migration 301). */
  check?: TeamCheck | null;
  test?: boolean;
}

const fmt = (n: number | null | undefined) => (n != null ? nf.format(n) : null);
const insta = (handle: string | null | undefined) => (handle ? `https://instagram.com/${handle.replace(/^@/, "")}` : null);

function business(b: any): Person {
  return {
    id: b.user_id,
    kind: "business",
    title: b.company_name || "Unnamed company",
    name: b.profile?.name,
    status: b.approval_status,
    since: b.created_at,
    check: b.check,
    test: !!b.profile?.is_test_user,
    facts: [
      ["Website", "website", b.website],
      ["Instagram", "link", insta(b.instagram_handle)],
      ["Facebook", "text", b.facebook_handle],
      ["LinkedIn", "text", b.linkedin_handle],
      ["Email", "email", b.profile?.email],
      ["Phone", "phone", b.profile?.phone],
      ["Industry", "text", b.industry],
      ["City", "text", [b.city, b.state].filter(Boolean).join(", ")],
      ["GST", "text", b.gst_number],
      ["Address", "text", b.registered_address],
    ],
  };
}

function creator(c: any, note?: string | null): Person {
  const inf = c.influencer;
  return {
    id: c.user_id,
    kind: "creator",
    title: c.profile?.name || "Unnamed creator",
    name: inf?.username ? `@${inf.username}` : null,
    status: c.profile?.verification_status ?? "unverified",
    since: c.created_at ?? c.profile?.created_at,
    blocked: !(c.ownershipVerified ?? c.ownershipProven),
    note,
    facts: [
      ["Instagram", "link", insta(inf?.instagram_handle)],
      ["Followers", "text", fmt(inf?.instagram_followers)],
      ["Email", "email", c.profile?.email],
      ["Phone", "phone", c.profile?.phone],
      ["Niche", "text", inf?.niche?.join(", ")],
      ["Location", "text", c.profile?.location],
    ],
  };
}

const EMPTY: Record<Tab, string> = {
  businesses: "No business is waiting for your answer.",
  unsent: "Every business has sent its details or has been decided.",
  creators: "No creator is waiting for verification.",
  unasked: "Every creator has asked or has been decided.",
  decided: "Nothing has been decided yet.",
  links: "",
};

const STATUS: Record<string, [string, "success" | "warning" | "danger" | "neutral"]> = {
  approved: ["Approved", "success"],
  verified: ["Verified", "success"],
  rejected: ["Rejected", "danger"],
  pending_review: ["Waiting", "warning"],
  pending: ["Waiting", "warning"],
  in_review: ["In review", "warning"],
  needs_more_info: ["Asked for more", "warning"],
  unverified: ["Not asked", "neutral"],
};

export default function AdminApprovalsPage() {
  const biz = useAdminData<{ businesses: any[] }>("/api/admin/businesses");
  const ver = useAdminData<{ queue: any[]; creators?: any[] }>("/api/admin/verifications?include=creators");
  const { access } = useAdminAccess();
  const canDecide = !!access && allows(access, "approvals", "manage");
  const [tab, setTab] = useState<Tab>("businesses");
  const [search, setSearch] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState("");

  const asked = useSearchParams().get("tab");
  useEffect(() => {
    setTab(asked === "creators" || asked === "links" || asked === "unsent" ? asked : "businesses");
  }, [asked]);

  const businesses = (biz.data?.businesses ?? []).map(business);
  const queue = (ver.data?.queue ?? []).filter((q) => q.role === "influencer").map((q) => creator(q, q.ai_reason));
  const others = (ver.data?.creators ?? []).map((c) => creator(c));

  const groups: Record<Tab, Person[]> = {
    links: [],
    // The soonest promise first. One that was rejected and sent new details is here too.
    businesses: businesses.filter((b) => b.check?.step === "sent").sort((a, b) => (a.check!.due_at ?? "").localeCompare(b.check!.due_at ?? "")),
    unsent: businesses.filter((b) => b.status === "pending_review" && b.check?.step !== "sent").sort((a, b) => Number(a.test) - Number(b.test) || a.since.localeCompare(b.since)),
    // Also anyone an admin moved back to waiting, who has no open check of their own.
    creators: [...queue, ...others.filter((c) => c.status === "in_review" && !queue.some((x) => x.id === c.id))].sort((a, b) => a.since.localeCompare(b.since)),
    // Proven handles first, since those can be verified right now.
    unasked: others.filter((c) => c.status !== "verified" && c.status !== "rejected" && c.status !== "in_review").sort((a, b) => Number(a.blocked) - Number(b.blocked)),
    decided: [...businesses.filter((b) => b.status !== "pending_review" && b.check?.step !== "sent"), ...others.filter((c) => c.status === "verified" || c.status === "rejected")],
  };

  const q = search.trim().toLowerCase();
  const shown = groups[tab].filter((p) => !q || [p.title, p.name, ...p.facts.map((f) => f[2])].some((v) => v?.toLowerCase().includes(q)));
  const chosen = shown.filter((p) => picked.has(p.id));
  const selectable = canDecide && tab !== "decided" && tab !== "links";
  const loading = tab === "businesses" || tab === "unsent" ? biz.loading : ver.loading || (tab === "decided" && biz.loading);
  const error = biz.error || ver.error;

  async function decide(people: Person[], decision: Decision) {
    // Approving a creator who has not proved the handle is refused by the server.
    const list = people.filter((p) => !(decision === "approve" && p.blocked));
    const skipped = people.length - list.length;
    if (!list.length) return void toast.error("None of these can be verified: their handle is not proven yet.");
    const verb = decision === "approve" ? "Approve" : decision === "reject" ? "Reject" : "Ask for more information from";
    const who = list.length === 1 ? list[0].title : `${list.length} accounts`;
    if (!window.confirm(`${verb} ${who}?\n\nEach one is told about your decision.${skipped ? `\n${skipped} with an unproven handle will be left out.` : ""}`)) return;

    let failed = 0;
    let firstError = "";
    for (const [i, p] of list.entries()) {
      setBusy(list.length > 1 ? `${i + 1} of ${list.length}` : p.id);
      const res =
        p.kind === "business"
          ? await apiFetch("/api/admin/businesses", { method: "PATCH", body: JSON.stringify({ user_id: p.id, approval_status: decision === "approve" ? "approved" : "rejected", ...(p.check?.step === "sent" ? { sent_at: p.check.sent_at } : {}) }) })
          : await apiFetch("/api/admin/verifications", { method: "PATCH", body: JSON.stringify({ user_id: p.id, status: decision === "approve" ? "verified" : decision === "reject" ? "rejected" : "needs_more_info" }) });
      if (!res.ok) {
        failed++;
        firstError ||= res.error ?? "";
      }
    }
    setBusy("");
    setPicked(new Set());
    adminDataChanged();
    if (failed) toast.error(`${failed} of ${list.length} not saved. ${firstError}`);
    else toast.success(list.length === 1 ? "Done. They have been told." : `${list.length} done. They have been told.`);
  }

  async function ask(people: Person[]) {
    setBusy("ask");
    // Only test accounts chosen: they are asked for real. Mixed in with others, they are left out.
    const done = await askForMissing(people.map((p) => p.id), people.every((p) => p.test));
    setBusy("");
    if (!done) return;
    if (done.ok) { setPicked(new Set()); adminDataChanged(); toast.success(done.say); } else toast.error(done.say);
  }

  const toggle = (id: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  return (
    <div className="admin-page">
      <PageHeader
        eyebrow="Trust & approvals"
        title="Account approvals"
        subtitle="Approve businesses and verify creators, one at a time or many together."
        icon={<Building2 />}
        actions={
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <Button variant="surface" size="sm" onClick={() => { void biz.reload(); void ver.reload(); }}>
              <RefreshCw /> Refresh
            </Button>
            {tab !== "links" && (
              <InputGroup icon={<Search />} className="w-full sm:w-64">
                <Input aria-label="Search this list" placeholder="Name, email, website…" value={search} onChange={(e) => setSearch(e.target.value)} />
              </InputGroup>
            )}
          </div>
        }
      />

      <div className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
        <SegmentedTabs
          className="w-max"
          value={tab}
          onValueChange={(t) => { setTab(t as Tab); setPicked(new Set()); }}
          tabs={[
            { value: "businesses", label: "Businesses to check", count: groups.businesses.length },
            { value: "unsent", label: "Businesses not finished", count: groups.unsent.length },
            { value: "creators", label: "Creators waiting", count: groups.creators.length },
            { value: "unasked", label: "Creators not asked", count: groups.unasked.length },
            { value: "decided", label: "Decided", count: groups.decided.length },
            { value: "links", label: "Link checks" },
          ]}
        />
      </div>
      {tab === "unsent" && (
        <p className="-mt-2 text-sm text-content-soft">
          These businesses joined but have not sent enough to be checked. Ask them for what is missing.
        </p>
      )}
      {tab === "unasked" && (
        <p className="-mt-2 text-sm text-content-soft">
          These creators never asked for verification. Those with a proven handle can be verified now.
        </p>
      )}

      {error && <ErrorBanner message={error} />}

      {selectable && shown.length > 0 && (
        <Card className="sticky top-16 z-10 flex flex-wrap items-center gap-3 px-4 py-3">
          <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-content">
            <input
              type="checkbox"
              className="size-4 accent-[var(--brand)]"
              checked={chosen.length === shown.length}
              onChange={(e) => setPicked(e.target.checked ? new Set(shown.map((p) => p.id)) : new Set())}
            />
            {chosen.length ? `${chosen.length} selected` : "Select all"}
          </label>
          {busy.includes(" of ") && <span className="flex items-center gap-1.5 text-sm text-content-muted"><Loader2 className="size-4 animate-spin" /> {busy}</span>}
          <div className="ml-auto flex flex-wrap gap-2">
            <Button size="sm" className="bg-ok text-white hover:bg-ok/90" disabled={!chosen.length || !!busy} onClick={() => decide(chosen, "approve")}>
              <BadgeCheck /> {tab === "businesses" || tab === "unsent" ? "Approve selected" : "Verify selected"}
            </Button>
            {tab === "unsent" && (
              <Button variant="brand" size="sm" disabled={!chosen.length || !!busy} onClick={() => ask(chosen)}>
                {busy === "ask" ? <Loader2 className="animate-spin" /> : <Send />} Ask for what is missing
              </Button>
            )}
            {tab === "creators" && (
              <Button variant="surface" size="sm" disabled={!chosen.length || !!busy} onClick={() => decide(chosen, "info")}>
                <HelpCircle /> Ask for info
              </Button>
            )}
            {tab === "creators" && (
              <Button variant="surface" size="sm" className="text-danger" disabled={!chosen.length || !!busy} onClick={() => decide(chosen, "reject")}>
                <X /> Reject selected
              </Button>
            )}
          </div>
        </Card>
      )}

      {tab === "links" ? (
        <LinkChecks />
      ) : loading ? (
        <div className="grid gap-3 lg:grid-cols-2">
          {[1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-52 w-full rounded-2xl" />)}
        </div>
      ) : shown.length === 0 ? (
        <Card>
          <EmptyState icon={<CheckCircle2 />} title={q ? "Nothing matches" : "All caught up"} description={q ? "Try another word." : EMPTY[tab]} />
        </Card>
      ) : (
        <div className="grid gap-3 lg:grid-cols-2 2xl:grid-cols-3">
          {shown.map((p) => (
            <PersonCard
              key={p.id}
              p={p}
              selectable={selectable}
              picked={picked.has(p.id)}
              onPick={() => toggle(p.id)}
              busy={!!busy}
              acting={busy === p.id}
              decide={selectable ? (d) => decide([p], d) : undefined}
              canAsk={tab === "creators"}
              canReject={tab !== "unasked"}
              manage={tab === "decided"}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function PersonCard({
  p, selectable, picked, onPick, busy, acting, decide, canAsk, canReject, manage,
}: {
  p: Person;
  selectable: boolean;
  picked: boolean;
  onPick: () => void;
  busy: boolean;
  acting: boolean;
  decide?: (d: Decision) => void;
  canAsk: boolean;
  canReject: boolean;
  /** A decided account: change the decision, remove Verified, suspend. */
  manage?: boolean;
}) {
  const [managing, setManaging] = useState(false);
  const peek = usePeek();
  const [label, variant] = STATUS[p.status] ?? [p.status, "neutral"];
  return (
    <Card
      onClick={() => peek?.(p.id)}
      className={`flex cursor-pointer flex-col gap-4 p-5 transition-colors hover:border-brand ${picked ? "border-brand ring-2 ring-brand/30" : ""}`}
    >
      <div className="flex items-start gap-3">
        {selectable && (
          <input
            type="checkbox"
            aria-label={`Select ${p.title}`}
            className="mt-3 size-4 shrink-0 accent-[var(--brand)]"
            checked={picked}
            onClick={(e) => e.stopPropagation()}
            onChange={onPick}
          />
        )}
        <Avatar name={p.title} size="md" square />
        <div className="min-w-0 flex-1">
          <button type="button" className="block max-w-full truncate text-left text-base font-semibold text-content hover:text-brand">
            {p.title}
          </button>
          <div className="truncate text-sm text-content-muted">
            {p.kind === "creator" ? "Creator" : "Business"}{p.name ? ` · ${p.name}` : ""} · joined {ago(p.since)}
          </div>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          {p.check?.step === "sent" ? <DueBadge check={p.check} /> : <Badge variant={variant} size="sm">{label}</Badge>}
          {p.test && <Badge variant="neutral" size="sm">Test account</Badge>}
        </div>
      </div>

      <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5">
        {p.facts.filter((f) => f[2]).map(([name, field, value]) => (
          <div key={name} className={field === "email" || field === "website" || field === "link" ? "col-span-2 min-w-0" : "min-w-0"}>
            <dt className="text-xs text-content-muted">{name}</dt>
            <dd className="text-sm text-content [overflow-wrap:anywhere]"><Linked field={field} value={value} /></dd>
          </div>
        ))}
      </dl>

      {p.check && !manage && <BusinessProofs userId={p.id} check={p.check} canOpen={!!decide} />}

      {p.kind === "creator" && p.status !== "verified" && (
        <p className={`text-sm ${p.blocked ? "text-content-muted" : "font-semibold text-ok"}`}>
          {p.blocked ? "Handle not proven yet, so they cannot be verified." : "Handle proven. Ready to verify."}
        </p>
      )}
      {p.note && <p className="text-xs text-content-muted">{p.note}</p>}

      {manage && (
        <div className="mt-auto space-y-3 border-t border-hairline pt-4" onClick={(e) => e.stopPropagation()}>
          <Button variant="surface" size="sm" aria-expanded={managing} onClick={() => setManaging((v) => !v)}>Change</Button>
          {managing && <AccountControls bare userId={p.id} role={p.kind === "business" ? "business_owner" : "influencer"} status={p.status} />}
        </div>
      )}

      {decide && p.check && <BusinessAnswer userId={p.id} name={p.title} check={p.check} />}
      {decide && !p.check && (
        <div className="mt-auto flex flex-wrap gap-2 border-t border-hairline pt-4" onClick={(e) => e.stopPropagation()}>
          <Button size="sm" className="bg-ok text-white hover:bg-ok/90" disabled={busy || p.blocked} onClick={() => decide("approve")}>
            {acting ? <Loader2 className="animate-spin" /> : <BadgeCheck />} {p.kind === "business" ? "Approve" : "Verify"}
          </Button>
          {canAsk && (
            <Button variant="surface" size="sm" disabled={busy} onClick={() => decide("info")}>Ask for info</Button>
          )}
          {canReject && (
            <Button variant="surface" size="sm" className="text-danger" disabled={busy} onClick={() => decide("reject")}>
              <X /> Reject
            </Button>
          )}
        </div>
      )}
    </Card>
  );
}
