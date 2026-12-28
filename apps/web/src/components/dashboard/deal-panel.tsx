"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  Check,
  ChevronDown,
  FolderKanban,
  Handshake,
  Hourglass,
  Loader2,
  X,
  UserRound,
} from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { useRealtimeRefresh } from "@/hooks/use-realtime-refresh";
import { VerifiedMark } from "@/components/icons/verified-mark";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input, Label, Textarea } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { styleForStatus } from "@/lib/project-status";

export interface ProjectSummary {
  id: number;
  title: string;
  description?: string | null;
  budget?: number | string | null;
  advance_amount?: number | string | null;
  due_date?: string | null;
  status: string;
  current_stage?: string | null;
  created_by_user_id?: string | null;
  created_at?: string;
}

export interface ProposalSummary {
  id: string;
  title: string;
  description?: string | null;
  budget?: number | string | null;
  advance_amount?: number | string | null;
  due_date?: string | null;
  note?: string | null;
  review_note?: string | null;
  status: string;
  proposed_by: string;
  resolved_by?: string | null;
  resolved_at?: string | null;
  created_at: string;
}

export interface DealState {
  other_user_id: string | null;
  partner: { id: string; name?: string | null; role?: string | null; slug?: string | null; verified_badge?: boolean | null } | null;
  request: {
    id: string;
    from_user_id: string;
    to_user_id: string;
    status: string;
    message?: string | null;
    budget?: number | string | null;
    created_at: string;
  } | null;
  /** Live projects with this partner, newest first — the working history. */
  projects: ProjectSummary[];
  /**
   * A project migration 069 created in 'pending_acceptance'. Not started work:
   * it is shown as pending terms until 071 converts it into a real proposal.
   */
  legacy_pending: ProjectSummary | null;
  /**
   * The most recent terms that were turned down, when nothing is pending.
   * Kept visible so a decline leaves a record instead of vanishing.
   */
  last_declined: ProposalSummary | null;
  /** Terms on the table. Not a project — it exists only in this conversation. */
  proposal: {
    id: string;
    title: string;
    description?: string | null;
    budget?: number | string | null;
    advance_amount?: number | string | null;
    due_date?: string | null;
    note?: string | null;
    status: string;
    proposed_by: string;
    created_at: string;
  } | null;
  viewer: {
    can_respond_to_request: boolean;
    can_cancel_request: boolean;
    can_propose: boolean;
    can_respond_to_proposal: boolean;
    can_withdraw_proposal: boolean;
    can_respond_to_legacy_pending: boolean;
    awaiting_me: boolean;
  };
}

const money = (v: unknown) =>
  v == null || v === "" ? null : `₹${Number(v).toLocaleString("en-IN")}`;

/**
 * The last answer per person and chat, for this visit. Going back to a chat then shows its
 * card at once, instead of pushing the messages down when it arrives.
 */
const seen = new Map<string, DealState>();

/**
 * The deal card that sits above a conversation.
 *
 * It carries the negotiation from "a request landed" all the way to "the
 * project is live", so the two parties never have to leave the chat to move
 * things forward:
 *
 *   pending request  → accept / decline right here
 *   accepted         → talk it through, then either side proposes the project
 *   proposed         → the other side accepts the terms (or declines to keep talking)
 *   active           → a link through to the project workspace
 */
export function DealPanel({
  conversationId,
  userId,
  onProjectCreated,
}: {
  conversationId: string;
  /** Needed only to scope the realtime watch below to this viewer's own rows. */
  userId?: string | null;
  onProjectCreated?: () => void;
}) {
  const seenKey = `${userId}:${conversationId}`;
  const [deal, setDeal] = useState<DealState | null>(() => seen.get(seenKey) ?? null);
  const [loading, setLoading] = useState(() => !seen.has(seenKey));
  const [busy, setBusy] = useState(false);
  const [composing, setComposing] = useState(false);
  const [prefill, setPrefill] = useState<ProposalSummary | null>(null);
  const [declining, setDeclining] = useState(false);
  // Set while the receiver edits the terms they were sent: the pending
  // proposal is closed first, then the revised one goes out.
  const [counterOf, setCounterOf] = useState<string | null>(null);
  const [declineNote, setDeclineNote] = useState("");
  const [expanded, setExpanded] = useState(true);

  const load = useCallback(async () => {
    const res = await apiFetch<DealState>(`/api/conversations/${conversationId}/deal`);
    if (res.ok && res.data) {
      seen.set(seenKey, res.data);
      setDeal(res.data);
    }
    setLoading(false);
  }, [conversationId, seenKey]);

  useEffect(() => {
    setLoading(!seen.has(seenKey));
    setComposing(false);
    setPrefill(null);
    load();
  }, [seenKey, load]);

  // This panel had NO realtime of its own — it loaded once on mount and
  // nothing told it the other side had acted. respond_to_proposal's accept
  // path inserts the new campaign_projects row, which is what wakes this up
  // for an accept; collab_requests is watched too since it's what "awaiting
  // reply" reflects before any proposal exists.
  //
  // project_proposals is filtered on conversation_id, not a participant's
  // user id like the other two: the only party recorded directly on that
  // table is proposed_by (the sender), so a filter keyed on the RECIPIENT's
  // id could never match — and withdrawing is only ever done by the
  // proposer, so it is specifically the recipient's panel that needs to see
  // it disappear. conversation_id is the column every row carries for both
  // sides, and this panel already has it. Migration 148 covers why a
  // conversation_id filter doesn't widen access (RLS still gates delivery).
  useRealtimeRefresh({
    channelName: "dashboard-deal-panel-live",
    enabled: !!userId,
    watches: userId
      ? [
          { table: "collab_requests", filters: [`from_user_id=eq.${userId}`, `to_user_id=eq.${userId}`] },
          { table: "campaign_projects", filters: [`owner_user_id=eq.${userId}`, `counterparty_user_id=eq.${userId}`] },
          { table: "project_proposals", filters: [`conversation_id=eq.${conversationId}`] },
        ]
      : [],
    onChange: load,
  });

  const respondToRequest = async (status: "accepted" | "declined" | "cancelled") => {
    if (!deal?.request) return;
    setBusy(true);
    try {
      const res = await apiFetch("/api/collabs", {
        method: "PATCH",
        body: JSON.stringify({ id: deal.request.id, status }),
      });
      if (!res.ok) throw new Error(res.error || "Could not update the request");
      toast.success(
        status === "accepted"
          ? "Request accepted — agree on the terms here, then create the project."
          : `Request ${status}.`,
      );
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  };

  const respondToProposal = async (action: "accept" | "decline" | "withdraw") => {
    const proposalId = deal?.proposal?.id;
    if (!proposalId) return;
    setBusy(true);
    try {
      const res = await apiFetch<{
        conversions: { used: number; limit: number } | null;
      }>(`/api/conversations/${conversationId}/deal`, {
        method: "PATCH",
        body: JSON.stringify({
          proposal_id: proposalId,
          action,
          ...(action === "decline" && declineNote.trim() ? { note: declineNote.trim() } : {}),
        }),
      });
      if (!res.ok) throw new Error(res.error || "Could not respond to the terms");
      const conv = res.data?.conversions;
      toast.success(
        action === "accept"
          ? conv
            ? `Project started. You've used ${conv.used} of ${conv.limit} free project conversions${
                conv.limit - conv.used > 0
                  ? ` — ${conv.limit - conv.used} left.`
                  : " — upgrade to Pro for unlimited."
              }`
            : "Project started — both sides agreed on the terms."
          : action === "withdraw"
            ? "Terms withdrawn."
            : "Terms declined. Keep talking here and propose new ones when you're ready.",
      );
      setDeclining(false);
      setDeclineNote("");
      await load();
      onProjectCreated?.();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center gap-2 border-b border-hairline bg-surface-card px-4 py-3 text-xs font-semibold text-content-muted">
        <Loader2 className="size-3.5 animate-spin" /> Loading deal…
      </div>
    );
  }

  // Always on show, both ways round: this chat is where a brand and a creator land
  // once a request is accepted, and the only way back to the other one's page.
  const slug = deal?.partner?.slug;
  const profileLink = slug ? (
    <Link
      href={deal?.partner?.role === "business_owner" ? `/b/${slug}` : `/${slug}`}
      className="inline-flex min-h-8 shrink-0 items-center gap-1 text-xs font-semibold text-brand hover:underline"
    >
      <UserRound className="size-3.5" /> See profile
    </Link>
  ) : null;

  if (!deal?.request) {
    return profileLink && <div className="border-b border-hairline bg-surface-card px-4 py-1.5">{profileLink}</div>;
  }

  const request = deal.request;
  const { proposal, viewer, partner } = deal;
  const projects = deal.projects ?? [];
  const legacyPending = deal.legacy_pending;
  const openProject = projects.find((p) => p.status !== "completed" && p.status !== "cancelled") ?? null;
  const pendingTerms = proposal ?? legacyPending;
  const declined = deal.last_declined;
  const iDeclined = declined?.resolved_by === deal.other_user_id ? false : true;
  // What became of the ORIGINAL request. Pending terms are a NEW deal and must
  // never restate the outcome of the one that started this relationship.
  // Once the request has produced projects, the projects list below says
  // everything the request card would — showing both just repeats the same
  // collaboration twice. Keep the card only while the request itself is still
  // the story: awaiting a decision, or nothing has come of it yet.
  const showRequestCard = request.status !== "accepted" || projects.length === 0;
  const requestOutcome =
    request.status !== "accepted"
      ? `Request ${request.status}`
      : openProject
        ? "Led to an ongoing project"
        : projects.length > 0
          ? "Completed"
          : "Request accepted";
  const title = request.message?.split("\n")[0] || "Collaboration request";
  const detail = request.message?.includes("\n")
    ? request.message.split("\n\n").slice(1).join(" ")
    : null;

  return (
    <div className="border-b border-hairline bg-surface-card">
      <div className="flex items-center gap-3 px-4 pb-1.5 pt-3">
      {profileLink}
      <button
        onClick={() => setExpanded((v) => !v)}
        className="flex min-w-0 flex-1 flex-wrap items-center gap-2 text-left"
      >
        <Handshake className="size-3.5 shrink-0 text-brand" />
        <span className="text-[0.6875rem] font-bold uppercase tracking-[0.08em] text-brand">
          The deal
        </span>
        {openProject && (
          <Badge variant={styleForStatus(openProject.status).variant} size="sm" dot>
            Project ongoing
          </Badge>
        )}
        {pendingTerms && (
          <Badge variant="warning" size="sm" dot>
            {projects.length > 0 ? "New terms awaiting approval" : "Terms awaiting approval"}
          </Badge>
        )}
        {!openProject && !pendingTerms && request.status === "accepted" && (
          <Badge variant="neutral" size="sm" dot>
            In discussion
          </Badge>
        )}
        {projects.length > 0 && (
          <span className="text-[0.6875rem] font-semibold text-content-muted">
            {projects.length} project{projects.length > 1 ? "s" : ""} together
          </span>
        )}
        <ChevronDown
          className={cn(
            "ml-auto size-3.5 text-content-muted transition-transform",
            !expanded && "-rotate-90",
          )}
        />
      </button>
      </div>

      {expanded && (
        // A single gap governs every block below instead of each one carrying
        // its own ad-hoc mt-*/mb-* — the "Create project" button was landing
        // flush against the projects list above it in some branches because
        // its own margin wasn't the only thing standing between them, and a
        // handful of individually-tuned margins is exactly the setup where
        // that kind of gap silently goes missing. One flex gap can't do that.
        <div className="flex flex-col gap-4 px-4 pb-3.5">
          {/* Ownership trust signal — only meaningful when the other side is a
              creator, i.e. only a business viewer ever sees this. */}
          {partner?.role === "influencer" && (
            partner.verified_badge ? (
              <Badge variant="verified" size="sm">
                <VerifiedMark className="size-3" /> Verified by Influnet
              </Badge>
            ) : (
              <div className="rounded-xl border border-warn/30 bg-warn-soft p-3 text-xs text-warn">
                <p className="font-bold">Ownership not verified</p>
                <p className="mt-0.5 text-warn/90">
                  {partner.name || "This creator"} hasn&apos;t confirmed they control the
                  social accounts on their profile.
                </p>
              </div>
            )
          )}

          {/* The originating request. Hidden once the projects list below
              supersedes it — see showRequestCard. */}
          {showRequestCard && (
          <div className="rounded-xl border border-hairline bg-surface-muted p-3">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-bold text-content">{title}</p>
              <Badge
                variant={
                  request.status !== "accepted"
                    ? "neutral"
                    : projects.length > 0 && !openProject
                      ? "success"
                      : "brand"
                }
                size="sm"
              >
                {requestOutcome}
              </Badge>
            </div>
            {detail && <p className="mt-1 text-xs text-content-soft">{detail}</p>}
            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-content-soft">
              {money(request.budget) && (
                <span>
                  {projects.length > 0 ? "Originally asked for:" : "Opening budget:"}{" "}
                  <span className="font-bold text-content">{money(request.budget)}</span>
                </span>
              )}
            </div>

            {viewer.can_respond_to_request && (
              <div className="mt-2.5 flex gap-2">
                <Button size="sm" variant="brand" disabled={busy} onClick={() => respondToRequest("accepted")}>
                  <Check /> Accept & talk
                </Button>
                <Button size="sm" variant="surface" disabled={busy} onClick={() => respondToRequest("declined")}>
                  Decline
                </Button>
              </div>
            )}
            {viewer.can_cancel_request && (
              <p className="mt-2 text-xs font-semibold text-content-muted">
                Waiting for the creator to accept.
              </p>
            )}
          </div>
          )}

          {/* Every project run with this partner — completed ones stay visible
              so the working history sits alongside the current deal. */}
          {projects.length > 0 && (
            <div className="flex flex-col gap-1.5">
              <p className="text-[0.6875rem] font-bold uppercase tracking-[0.08em] text-content-muted">
                Projects with {partner?.name || "this partner"}
              </p>
              {projects.map((p) => {
                const style = styleForStatus(p.status);
                return (
                  <Link
                    key={p.id}
                    href={`/dashboard/projects/${p.id}`}
                    className={cn(
                      "flex items-center gap-2 rounded-xl border px-3 py-2.5 transition-colors hover:brightness-[0.98]",
                      style.surface,
                    )}
                  >
                    <span className={cn("flex size-7 shrink-0 items-center justify-center rounded-lg", style.chip)}>
                      <FolderKanban className="size-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-bold text-content">{p.title}</span>
                      <span className="block text-xs text-content-soft">
                        {style.label}
                        {money(p.budget) ? ` · ${money(p.budget)}` : ""}
                      </span>
                    </span>
                    <Badge variant={style.variant} size="sm">
                      {style.label}
                    </Badge>
                  </Link>
                );
              })}
            </div>
          )}

          {/* Terms on the table. Deliberately NOT a project yet — nothing is
              created until the other side accepts. */}
          {pendingTerms && (
            <div className="rounded-xl border border-warn/30 bg-warn-soft p-3">
              <div className="flex items-center gap-2">
                <Hourglass className="size-3.5 shrink-0 text-warn" />
                <p className="text-sm font-bold text-content">{pendingTerms.title}</p>
                <Badge variant="warning" size="sm">
                  {projects.length > 0 ? "New deal — not started" : "Not started — awaiting approval"}
                </Badge>
              </div>
              {pendingTerms.description && (
                <p className="mt-1 text-xs text-content-soft">{pendingTerms.description}</p>
              )}
              <dl className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-content-soft">
                {money(pendingTerms.budget) && (
                  <div>
                    Budget <span className="font-bold text-content">{money(pendingTerms.budget)}</span>
                  </div>
                )}
                {money(pendingTerms.advance_amount) && (
                  <div>
                    Advance{" "}
                    <span className="font-bold text-content">{money(pendingTerms.advance_amount)}</span>
                  </div>
                )}
                {pendingTerms.due_date && (
                  <div>
                    Due <span className="font-bold text-content">{pendingTerms.due_date}</span>
                  </div>
                )}
              </dl>
              {proposal?.note && (
                <p className="mt-1.5 text-xs italic text-content-soft">“{proposal.note}”</p>
              )}

              {viewer.can_respond_to_proposal ? (
                declining ? (
                  <div className="mt-2.5 flex flex-col gap-2">
                    <Input
                      autoFocus
                      placeholder="What needs to change? (optional, but it helps)"
                      value={declineNote}
                      onChange={(e) => setDeclineNote(e.target.value)}
                      maxLength={2000}
                    />
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" variant="surface" disabled={busy} onClick={() => respondToProposal("decline")}>
                        <X /> Send decline
                      </Button>
                      <Button size="sm" variant="ghost" disabled={busy} onClick={() => setDeclining(false)}>
                        Back
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    <Button size="sm" variant="brand" disabled={busy} onClick={() => respondToProposal("accept")}>
                      <Check /> Accept & start project
                    </Button>
                    <Button
                      size="sm"
                      variant="surface"
                      disabled={busy}
                      onClick={() => {
                        setPrefill(proposal as ProposalSummary);
                        setCounterOf(proposal!.id);
                        setComposing(true);
                      }}
                    >
                      Edit terms & send back
                    </Button>
                    <Button size="sm" variant="surface" disabled={busy} onClick={() => setDeclining(true)}>
                      <X /> Decline & keep talking
                    </Button>
                  </div>
                )
              ) : (
                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                  <p className="text-xs font-semibold text-content-muted">
                    Waiting on {partner?.name || "the other side"} to accept.
                  </p>
                  {viewer.can_withdraw_proposal && (
                    <Button size="sm" variant="surface" disabled={busy} onClick={() => respondToProposal("withdraw")}>
                      Withdraw
                    </Button>
                  )}
                </div>
              )}
            </div>
          )}

          {/* A decline is part of the negotiation, not the end of it. The
              refused terms stay on screen with the reason, and either side can
              open a fresh proposal pre-filled from them. */}
          {declined && !pendingTerms && (
            <div className="rounded-xl border border-hairline bg-surface-muted p-3">
              <div className="flex flex-wrap items-center gap-2">
                <X className="size-3.5 shrink-0 text-content-muted" />
                <p className="text-sm font-bold text-content-soft line-through">{declined.title}</p>
                <Badge variant="neutral" size="sm">
                  {declined.status === "withdrawn" ? "Withdrawn" : "Declined"}
                </Badge>
              </div>
              <dl className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-content-muted">
                {money(declined.budget) && <div>Budget {money(declined.budget)}</div>}
                {money(declined.advance_amount) && <div>Advance {money(declined.advance_amount)}</div>}
                {declined.due_date && <div>Due {declined.due_date}</div>}
              </dl>
              {declined.review_note && (
                <p className="mt-1.5 text-xs italic text-content-soft">
                  Reason: “{declined.review_note}”
                </p>
              )}
              <p className="mt-1.5 text-xs text-content-muted">
                {declined.status === "withdrawn"
                  ? "These terms were withdrawn."
                  : iDeclined
                    ? "You turned these terms down. Talk it through below, then put new ones forward."
                    : `${partner?.name || "They"} turned these terms down. Talk it through below, then try again.`}
              </p>
              {viewer.can_propose && !composing && (
                <Button
                  size="sm"
                  variant="brand"
                  className="mt-2.5"
                  onClick={() => {
                    setPrefill(declined);
                    setComposing(true);
                  }}
                >
                  <FolderKanban /> Propose new terms
                </Button>
              )}
            </div>
          )}

          {viewer.can_propose && !composing && !declined && (
            <Button size="sm" variant="brand" onClick={() => setComposing(true)}>
              <FolderKanban /> Create project
            </Button>
          )}

          {(viewer.can_propose || counterOf) && composing && (
            <ProposalForm
              counterOf={counterOf}
              request={request}
              busy={busy}
              setBusy={setBusy}
              onCancel={() => {
                setComposing(false);
                setPrefill(null);
                setCounterOf(null);
              }}
              conversationId={conversationId}
              prefill={prefill}
              onCreated={async () => {
                setComposing(false);
                setCounterOf(null);
                await load();
                onProjectCreated?.();
              }}
            />
          )}
        </div>
      )}
    </div>
  );
}

/**
 * The terms form. Pre-filled from the original request so the common case —
 * "we agreed on what they asked for" — is a single click, while the negotiated
 * budget / advance / due date can all be overridden.
 */
function ProposalForm({
  counterOf,
  request,
  conversationId,
  prefill,
  busy,
  setBusy,
  onCancel,
  onCreated,
}: {
  /** A pending proposal to close before sending this revision. */
  counterOf?: string | null;
  request: NonNullable<DealState["request"]>;
  conversationId: string;
  /** Terms that were turned down — start from those rather than a blank form. */
  prefill?: ProposalSummary | null;
  busy: boolean;
  setBusy: (v: boolean) => void;
  onCancel: () => void;
  onCreated: () => void;
}) {
  const [title, setTitle] = useState(prefill?.title || request.message?.split("\n")[0] || "");
  const [description, setDescription] = useState(
    prefill?.description ??
      (request.message?.includes("\n") ? request.message.split("\n\n").slice(1).join("\n\n") : ""),
  );
  const [budget, setBudget] = useState(
    prefill?.budget != null ? String(prefill.budget) : request.budget != null ? String(request.budget) : "",
  );
  const [advance, setAdvance] = useState(prefill?.advance_amount != null ? String(prefill.advance_amount) : "");
  const [dueDate, setDueDate] = useState(prefill?.due_date || "");
  const [flowKey, setFlowKey] = useState<"full" | "short_pay_after" | "short_pay_before">(
    (prefill as any)?.flow_key === "short_pay_after" || (prefill as any)?.flow_key === "short_pay_before"
      ? (prefill as any).flow_key
      : "full"
  );
  const [note, setNote] = useState("");
  const [deliverables, setDeliverables] = useState((prefill as any)?.deliverables || "");
  const [isBarter, setIsBarter] = useState((prefill as any)?.is_barter || false);
  const [barterDetails, setBarterDetails] = useState((prefill as any)?.barter_details || "");

  const isShort = flowKey !== "full";

  const submit = async () => {
    if (!title.trim()) {
      toast.error("Give the project a title.");
      return;
    }
    if (isShort && !dueDate) {
      toast.error("A short-term project needs a delivery date.");
      return;
    }
    if (isShort && (!budget || Number(budget) <= 0) && !isBarter) {
      toast.error("A short-term project needs a budget or must be marked as barter.");
      return;
    }
    if (isBarter && !barterDetails.trim()) {
      toast.error("Barter projects need a description of what is being exchanged.");
      return;
    }
    if (!isShort && advance && budget && Number(advance) > Number(budget)) {
      toast.error("The advance can’t be more than the total budget.");
      return;
    }
    setBusy(true);
    try {
      if (counterOf) {
        const closed = await apiFetch(`/api/conversations/${conversationId}/deal`, {
          method: "PATCH",
          body: JSON.stringify({ proposal_id: counterOf, action: "decline", note: "Counter-proposal sent" }),
        });
        if (!closed.ok) throw new Error(closed.error || "Could not close the earlier terms");
      }
      const res = await apiFetch<{ proposal_id: string }>(`/api/conversations/${conversationId}/deal`, {
        method: "POST",
        body: JSON.stringify({
          collab_request_id: request.id,
          title: title.trim(),
          description,
          flow_key: flowKey,
          ...(budget ? { budget: Number(budget) } : {}),
          ...(!isShort && advance ? { advance_amount: Number(advance) } : {}),
          ...(dueDate ? { due_date: dueDate } : {}),
          ...(note ? { note } : {}),
          ...(deliverables ? { deliverables } : {}),
          ...(isBarter ? { is_barter: true, barter_details: barterDetails } : {}),
        }),
      });
      if (!res.ok) throw new Error(res.error || "Could not send the terms");
      toast.success("Terms sent — the project starts once the other side accepts.");
      onCreated();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-4 rounded-xl border border-brand/30 bg-brand-soft/40 p-3">
      <p className="text-xs font-bold uppercase tracking-[0.08em] text-brand">
        {prefill ? "Revised terms" : "Proposed terms"}
      </p>
      <p className="mt-0.5 text-xs text-content-soft">
        {prefill
          ? "Adjusted from the terms that were turned down. Change what you agreed and send again."
          : "These go to the other side for approval — the project starts once they accept."}
      </p>

      <div className="mt-2.5 flex flex-col gap-2">
        <Input
          placeholder="Project title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          maxLength={200}
        />
        <Textarea
          placeholder="What's being delivered?"
          rows={2}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          maxLength={4000}
        />

        {/* Flow kind selector.
            All three flow_key values the backend actually supports (see
            packages/core/src/project-lifecycle.ts and migration 119) belong
            here. short_pay_before existed as a full, tested lifecycle —
            propose_project() validated it, the E2E suite covered it — with
            no way for a real user to ever pick it: `flowKey`'s state type
            already listed it, but this options array stopped at two, so it
            was reachable only by editing a prefilled proposal that already
            carried it. Found 2026-09-16 checking this flow end-to-end. */}
        <div className="flex gap-2">
          {([
            { key: "full" as const, label: "Full project", desc: "12-stage guided pipeline" },
            { key: "short_pay_after" as const, label: "Short-term", desc: "Deliver then get paid" },
            { key: "short_pay_before" as const, label: "Pay first", desc: "Get paid, then deliver" },
          ]).map((opt) => (
            <button
              key={opt.key}
              type="button"
              onClick={() => { setFlowKey(opt.key); if (opt.key !== "full") setAdvance(""); }}
              className={`flex-1 rounded-lg border p-2.5 text-left transition-colors ${
                flowKey === opt.key
                  ? "border-brand bg-brand-soft/60 ring-1 ring-brand"
                  : "border-hairline bg-surface hover:border-hairline-strong"
              }`}
            >
              <span className="block text-sm font-bold text-content">{opt.label}</span>
              <span className="block text-[0.625rem] text-content-muted">{opt.desc}</span>
            </button>
          ))}
        </div>

        {/* Short-flow specific fields */}
        {isShort && (
          <>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div>
                <Label htmlFor="deal-budget">Budget (₹) *</Label>
                <Input id="deal-budget" type="number" min={0} placeholder={isBarter ? "0 (barter)" : "e.g. 30000"} value={budget} onChange={(e) => setBudget(e.target.value)} disabled={isBarter} />
              </div>
              <div>
                <Label htmlFor="deal-due">Due date *</Label>
                <Input id="deal-due" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
              </div>
            </div>
            <div>
              <Label htmlFor="deal-deliverables">Deliverables</Label>
              <Textarea id="deal-deliverables" placeholder="Specific deliverables for this short project…" rows={2} value={deliverables} onChange={(e) => setDeliverables(e.target.value)} maxLength={4000} />
            </div>
            <label className="flex items-center gap-2 text-sm text-content">
              <input type="checkbox" checked={isBarter} onChange={(e) => { setIsBarter(e.target.checked); if (e.target.checked) setBudget("0"); }} className="size-4 rounded border-hairline-strong" />
              This is a barter (no cash payment)
            </label>
            {isBarter && (
              <Textarea placeholder="What is being exchanged? (e.g. product for content)" rows={2} value={barterDetails} onChange={(e) => setBarterDetails(e.target.value)} maxLength={1000} />
            )}
          </>
        )}

        {/* Full-flow fields */}
        {!isShort && (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <div>
            <Label htmlFor="deal-budget">Total budget (₹)</Label>
            <Input
              id="deal-budget"
              type="number"
              min={0}
              placeholder="e.g. 30000"
              value={budget}
              onChange={(e) => setBudget(e.target.value)}
            />
          </div>
          <div>
            <Label htmlFor="deal-advance">Advance (₹)</Label>
            <Input
              id="deal-advance"
              type="number"
              min={0}
              placeholder="Optional"
              value={advance}
              onChange={(e) => setAdvance(e.target.value)}
            />
          </div>
          <div>
            <Label htmlFor="deal-due">Due date</Label>
            <Input
              id="deal-due"
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
            />
          </div>
        </div>
        )}
        <Input
          placeholder="Note to the other side (optional)"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={2000}
        />
      </div>

      <div className="mt-2.5 flex gap-2">
        <Button size="sm" variant="brand" disabled={busy} onClick={submit}>
          {busy ? <Loader2 className="animate-spin" /> : <Check />} Send for approval
        </Button>
        <Button size="sm" variant="surface" disabled={busy} onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
