"use client";
import { toast } from "sonner";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, ArrowDownLeft, ArrowUpRight, Check, ChevronRight, History, Inbox, MessageSquare, PauseCircle, RotateCcw, Trash2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { apiFetch } from "@/lib/api-client";
import { useRealtimeRefresh } from "@/hooks/use-realtime-refresh";
import { Avatar } from "@/components/ui/avatar";
import { Badge, statusVariant } from "@/components/ui/badge";
import { Button, ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { CreatorPicks } from "@/components/dashboard/creator-picks";
import { PlanNudge } from "@/components/dashboard/plan-nudge";
import { Skeleton } from "@/components/ui/skeleton";
import { Reveal } from "@/components/ui/motion";
import { InboundBoostPanel } from "@/components/dashboard/inbound-boost-panel";
import { ReportButton } from "@/components/safety/report-dialog";
import { cn } from "@/lib/utils";

interface CollabRequest {
  id: string;
  status: string;
  /** What became of this request — see deal_state in GET /api/collabs. */
  deal_state?: string;
  project?: { id: number; title: string; status: string } | null;
  message?: string | null;
  budget?: number | string | null;
  from_user_id: string;
  to_user_id: string;
  /** Opens the other side's page. */
  other_username?: string | null;
  sender?: { name?: string | null; avatar_url?: string | null } | null;
  receiver?: { name?: string | null; avatar_url?: string | null } | null;
  /** Only set when the sender is a business; null once Influnet approves them. */
  sender_business_approval_status?: string | null;
}

// The badge describes the DEAL, not the request row. An "accepted" request
// whose project finished should read as finished, not as something still
// waiting on you.
const DEAL_LABEL: Record<string, { label: string; variant: "success" | "brand" | "warning" | "neutral" | "danger" }> = {
  pending: { label: "Awaiting reply", variant: "warning" },
  on_hold: { label: "On hold", variant: "neutral" },
  declined: { label: "Declined", variant: "danger" },
  cancelled: { label: "Cancelled", variant: "neutral" },
  in_discussion: { label: "In discussion", variant: "brand" },
  in_progress: { label: "Project ongoing", variant: "brand" },
  // Green means finished, consistently with the projects list, the deal card
  // and the activity feed — see lib/project-status.ts.
  completed: { label: "Completed", variant: "success" },
  project_cancelled: { label: "Project cancelled", variant: "neutral" },
};

/** Requests per page. */
const PAGE = 50;

export default function RequestsPage() {
  const router = useRouter();
  const [requests, setRequests] = useState<CollabRequest[]>([]);
  const [userId, setUserId] = useState<string | null>(null);
  /** A business that may send requests: everyone but a rejected one. */
  const [suggests, setSuggests] = useState(false);
  const [loading, setLoading] = useState(true);
  // A ref, because the live refresh must ask for as many as are on screen.
  const limit = useRef(PAGE);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [actionIds, setActionIds] = useState<Set<string>>(new Set());
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  // Requests with a Decline in flight (undo window). Kept out of `open` so
  // the card doesn't sit there mid-decline while the undo toast is showing.
  const [decliningIds, setDecliningIds] = useState<Set<string>>(new Set());
  const declineTimers = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  useEffect(() => {
    return () => {
      // If the creator navigates away during the undo window, the decline
      // never happened server-side — safer than silently committing an
      // action they may have walked away from mid-thought. The request
      // simply stays "pending" and shows up again next visit.
      declineTimers.current.forEach((t) => clearTimeout(t));
    };
  }, []);

  useEffect(() => {
    const init = async () => {
      try {
        const sb = createClient();
        const {
          data: { user },
          error: authErr,
        } = await sb.auth.getUser();
        if (authErr) throw authErr;
        setUserId(user?.id ?? null);
        void sb.rpc("get_own_business_profile").then(({ data }) => {
          const status = (data as { approval_status?: string } | null)?.approval_status;
          setSuggests(!!status && status !== "rejected");
        });

        const res = await apiFetch<{ collabs: CollabRequest[]; has_more?: boolean }>(`/api/collabs?limit=${PAGE}`);
        if (!res.ok || !res.data) throw new Error(res.error || "HTTP error");
        setRequests(res.data.collabs || []);
        setHasMore(!!res.data.has_more);
      } catch (e) {
        console.error("[RequestsPage init error]:", e);
        setErrorMsg(e instanceof Error ? e.message : "Failed to load requests.");
      } finally {
        setLoading(false);
      }
    };
    init();
  }, []);

  // This page shows each request in full, so listing one is reading it. Told once
  // per request; it clears the Unread figure on the creator's Home.
  const toldOpened = useRef(new Set<string>());
  useEffect(() => {
    if (!userId) return;
    const ids = requests
      .filter((r) => r.to_user_id === userId && r.status === "pending" && !toldOpened.current.has(r.id))
      .map((r) => r.id)
      .slice(0, 200);
    if (!ids.length) return;
    ids.forEach((id) => toldOpened.current.add(id));
    void apiFetch("/api/collabs/opened", { method: "POST", body: JSON.stringify({ ids }) });
  }, [requests, userId]);

  const refreshRequests = async () => {
    const res = await apiFetch<{ collabs: CollabRequest[]; has_more?: boolean }>(`/api/collabs?limit=${limit.current}`);
    if (res.ok && res.data) {
      setRequests(res.data.collabs || []);
      setHasMore(!!res.data.has_more);
    }
  };

  const showOlder = async () => {
    limit.current += PAGE;
    setLoadingMore(true);
    await refreshRequests();
    setLoadingMore(false);
  };

  // Live updates: the other side accepting, declining, cancelling or sending a
  // new request rewrites this list without a reload. Two filters because a
  // postgres_changes listener takes one filter and a request is interesting
  // from either end.
  //
  // The refetch is held off while this page has an action of its own in flight,
  // including the decline undo window below — a refetch mid-undo would repaint
  // the card the user is currently un-declining. `shouldDefer` retries rather
  // than drops, so the update still lands once the page is idle.
  const busyRef = useRef(false);
  useEffect(() => {
    busyRef.current = actionIds.size > 0 || decliningIds.size > 0;
  }, [actionIds, decliningIds]);
  useRealtimeRefresh({
    channelName: "dashboard-requests-live",
    enabled: !!userId,
    watches: userId
      ? [
          {
            table: "collab_requests",
            filters: [`from_user_id=eq.${userId}`, `to_user_id=eq.${userId}`],
          },
        ]
      : [],
    onChange: refreshRequests,
    shouldDefer: () => busyRef.current,
  });

  // Fallback for accepted requests whose conversation predates this flow.
  const ensureConversation = async (otherUserId: string) => {
    const res = await apiFetch<{ conversation: { id: string } }>("/api/conversations", {
      method: "POST",
      body: JSON.stringify({ other_user_id: otherUserId }),
    });
    return res.ok ? (res.data?.conversation?.id ?? null) : null;
  };

  const openConversation = async (requestId: string, otherUserId: string) => {
    setActionIds((prev) => new Set(prev).add(requestId));
    const convId = await ensureConversation(otherUserId);
    setActionIds((prev) => {
      const s = new Set(prev);
      s.delete(requestId);
      return s;
    });
    router.push(convId ? `/dashboard/messages?conv=${convId}` : "/dashboard/messages");
  };

  // Accepting a request no longer creates a project — it opens the conversation
  // where the two sides agree on terms and then create the project together.
  const handleAction = async (requestId: string, status: string, otherUserId: string) => {
    setActionIds((prev) => new Set(prev).add(requestId));
    try {
      const res = await apiFetch<{ conversation_id?: string | null }>("/api/collabs", {
        method: "PATCH",
        body: JSON.stringify({ id: requestId, status }),
      });
      if (!res.ok) throw new Error(res.error || "Failed to update request");

      if (status === "accepted") {
        const convId =
          res.data?.conversation_id ?? (await ensureConversation(otherUserId));
        toast.success("Accepted — talk it through, then create the project together.");
        if (convId) {
          router.push(`/dashboard/messages?conv=${convId}`);
          return;
        }
      } else if (status === "on_hold") {
        toast.success("On hold. Accept or decline it whenever you're ready.");
      } else if (status === "pending") {
        const wasHeld = requests.find((r) => r.id === requestId)?.status === "on_hold";
        toast.success(wasHeld ? "Taken off hold." : "Reopened — they've been notified.");
      }
      await refreshRequests();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Something went wrong");
    } finally {
      setActionIds((prev) => {
        const s = new Set(prev);
        s.delete(requestId);
        return s;
      });
    }
  };

  // Decline is terminal on the recipient's side — once sent, the creator has
  // no way back to this exact request (the sender can send a fresh one, but
  // the creator can't undo a mis-tap themselves). A confirmation naming the
  // brand and budget, plus a short undo window before it actually commits,
  // gives them a real way to catch a mistake on a decision with real money
  // attached.
  const DECLINE_UNDO_MS = 6000;
  const declineWithConfirm = (
    requestId: string,
    otherUserId: string,
    brandName: string,
    budget?: number | string | null,
  ) => {
    const budgetLabel = budget != null && budget !== "" ? ` (₹${Number(budget).toLocaleString()})` : "";
    const confirmed = window.confirm(
      `Decline ${brandName}'s request${budgetLabel}? You won't be able to undo this after a few seconds.`,
    );
    if (!confirmed) return;

    setDecliningIds((prev) => new Set(prev).add(requestId));
    const timer = setTimeout(() => {
      declineTimers.current.delete(requestId);
      handleAction(requestId, "declined", otherUserId).finally(() => {
        setDecliningIds((prev) => {
          const s = new Set(prev);
          s.delete(requestId);
          return s;
        });
      });
    }, DECLINE_UNDO_MS);
    declineTimers.current.set(requestId, timer);

    toast(`Declining ${brandName}'s request…`, {
      duration: DECLINE_UNDO_MS,
      action: {
        label: "Undo",
        onClick: () => {
          const t = declineTimers.current.get(requestId);
          if (t) {
            clearTimeout(t);
            declineTimers.current.delete(requestId);
          }
          setDecliningIds((prev) => {
            const s = new Set(prev);
            s.delete(requestId);
            return s;
          });
          toast.success("Kept the request — no changes made.");
        },
      },
    });
  };

  // A request only belongs in the requests list while someone still has to act
  // on it. Once it is accepted, declined or cancelled the decision is made —
  // it becomes history, whatever later happened to the project it produced.
  const isOpen = (r: CollabRequest) => r.status === "pending" || r.status === "on_hold";
  const open = userId ? requests.filter((r) => isOpen(r) && !decliningIds.has(r.id)) : [];
  const sent = open.filter((r) => r.from_user_id === userId);
  const received = open.filter((r) => r.to_user_id === userId);
  const history = userId ? requests.filter((r) => !isOpen(r)) : [];

  if (errorMsg) {
    return (
      <div className="mx-auto max-w-5xl p-4 sm:p-6">
        <div className="flex items-center gap-3 rounded-2xl border border-danger/20 bg-danger-soft px-5 py-4 text-sm font-semibold text-danger">
          <AlertTriangle className="size-5 shrink-0" />
          {errorMsg}
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="mx-auto flex max-w-5xl flex-col gap-5 p-4 sm:p-6">
        <div className="space-y-2">
          <Skeleton className="h-7 w-56" />
          <Skeleton className="h-4 w-72" />
        </div>
        {[1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-24 w-full rounded-2xl" />
        ))}
      </div>
    );
  }

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-6 p-4 sm:p-6">
      <PageHeader
        title="Collaboration requests"
        subtitle="Requests waiting on a decision, and everything you have collaborated on before."
      />

      <PlanNudge />
      {suggests && <CreatorPicks />}

      {requests.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Inbox />}
            title="No requests yet"
            description="Requests will show up here once you start collaborating."
            action={<InboundBoostPanel />}
          />
        </Card>
      ) : (
        <div className="flex flex-col gap-8">
          {received.length > 0 && (
            <RequestGroup
              label="Waiting on you"
              icon={<ArrowDownLeft className="size-3.5" />}
              count={received.length}
            >
              {received.map((r) => (
                <RequestCard
                  key={r.id}
                  r={r}
                  isSender={false}
                  acting={actionIds.has(r.id)}
                  onAction={handleAction}
                  onDecline={declineWithConfirm}
                  onOpenConversation={openConversation}
                />
              ))}
            </RequestGroup>
          )}

          {sent.length > 0 && (
            <RequestGroup
              label="Awaiting their reply"
              icon={<ArrowUpRight className="size-3.5" />}
              count={sent.length}
            >
              {sent.map((r) => (
                <RequestCard
                  key={r.id}
                  r={r}
                  isSender
                  acting={actionIds.has(r.id)}
                  onAction={handleAction}
                  onOpenConversation={openConversation}
                />
              ))}
            </RequestGroup>
          )}

          {open.length === 0 && (
            <Card>
              <EmptyState
                icon={<Inbox />}
                title="Nothing waiting on you"
                description="Every request has been answered. Past collaborations are below."
                action={<InboundBoostPanel />}
              />
            </Card>
          )}

          {history.length > 0 && (
            <RequestGroup
              label="History"
              icon={<History className="size-3.5" />}
              count={history.length}
            >
              {history.map((r) => (
                <RequestCard
                  key={r.id}
                  r={r}
                  isSender={r.from_user_id === userId}
                  acting={actionIds.has(r.id)}
                  onAction={handleAction}
                  onOpenConversation={openConversation}
                />
              ))}
            </RequestGroup>
          )}

          {hasMore && (
            <Button variant="ghost" size="sm" disabled={loadingMore} onClick={showOlder} className="self-center">
              {loadingMore ? "Loading…" : "Show older requests"}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

function RequestGroup({
  label,
  icon,
  count,
  children,
}: {
  label: string;
  icon: React.ReactNode;
  count: number;
  children: React.ReactNode;
}) {
  return (
    <section>
      <div className="mb-3 flex items-center gap-2">
        <span className="flex items-center gap-1.5 text-[0.6875rem] font-bold uppercase tracking-[0.1em] text-brand">
          {icon}
          {label}
        </span>
        <Badge variant="brand" size="sm">
          {count}
        </Badge>
      </div>
      <div className="flex flex-col gap-2.5">{children}</div>
    </section>
  );
}

function RequestCard({
  r,
  isSender,
  acting,
  onAction,
  onDecline,
  onOpenConversation,
}: {
  r: CollabRequest;
  isSender: boolean;
  acting: boolean;
  onAction: (id: string, status: string, otherUserId: string) => void;
  onDecline?: (id: string, otherUserId: string, brandName: string, budget?: number | string | null) => void;
  onOpenConversation: (id: string, otherUserId: string) => void;
}) {
  const otherParty = isSender ? r.receiver : r.sender;
  const otherUserId = isSender ? r.to_user_id : r.from_user_id;
  const deal = DEAL_LABEL[r.deal_state || r.status] ?? { label: r.status, variant: "neutral" as const };
  const finished = r.deal_state === "completed";
  const title = r.message?.split("\n")[0] || "Collaboration request";
  const detail = r.message?.includes("\n")
    ? r.message.split("\n\n").slice(1).join(" ")
    : null;

  return (
    <Reveal>
      <Card
        className={cn(
          "flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5",
          finished && "border-ok/30 bg-ok-soft/40",
        )}
      >
        <div className="flex min-w-0 gap-3">
          <Avatar name={otherParty?.name} src={otherParty?.avatar_url} size="md" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              {r.other_username ? (
                <Link href={`/${r.other_username}`} className="flex min-h-8 items-center gap-0.5 text-sm font-bold text-content hover:underline">
                  {otherParty?.name || "Unknown"}<ChevronRight className="size-4 text-content-muted" aria-label="See profile" />
                </Link>
              ) : (
                <span className="text-sm font-bold text-content">{otherParty?.name || "Unknown"}</span>
              )}
              <Badge variant={deal.variant} size="sm" dot>
                {deal.label}
              </Badge>
              {!isSender && r.sender_business_approval_status && r.sender_business_approval_status !== "approved" && (
                <Badge
                  variant="warning"
                  size="sm"
                  title="This business hasn't been reviewed by Influnet yet — you can still respond, just go in with that in mind."
                >
                  <AlertTriangle /> Not yet verified by Influnet
                </Badge>
              )}
            </div>
            <p className="mt-1 truncate text-sm font-semibold text-content">{title}</p>
            {detail && <p className="truncate text-xs text-content-soft">{detail}</p>}
            {r.status === "declined" && (
              <p className="mt-1 flex items-center gap-1 text-xs text-danger">
                <Trash2 size={11} />
                {isSender
                  ? "They passed on this one. You can reach out again with revised terms."
                  : "You passed on this one. Changed your mind? You can reopen it."}
              </p>
            )}
            {r.budget != null && r.budget !== "" && (
              <p className="mt-1 text-xs text-content-soft">
                Budget:{" "}
                <span className="font-bold text-content">
                  ₹{Number(r.budget).toLocaleString()}
                </span>
              </p>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2 self-end sm:self-center">
          {isSender && (r.status === "pending" || r.status === "on_hold") && (
            <Button
              variant="surface"
              size="sm"
              disabled={acting}
              onClick={() => onAction(r.id, "cancelled", otherUserId)}
            >
              {acting ? "…" : "Cancel"}
            </Button>
          )}

          {!isSender && (r.status === "pending" || r.status === "on_hold") && (
            <>
              <Button
                variant="brand"
                size="sm"
                disabled={acting}
                onClick={() => onAction(r.id, "accepted", otherUserId)}
              >
                <Check /> {acting ? "…" : "Accept"}
              </Button>
              {/* A confirmed, undoable decline — this is a real decision with
                  money attached and, once it commits, the creator can't take
                  it back themselves. Visually distinct (ghost, not "surface")
                  so it doesn't read as equally weighted against Accept. */}
              <Button
                variant="ghost"
                size="sm"
                disabled={acting}
                onClick={() => onDecline?.(r.id, otherUserId, otherParty?.name || "This brand", r.budget)}
              >
                Decline
              </Button>
              {/* Not ready to decide: park it. It stays here, and the sender
                  sees "On hold" rather than silence. */}
              {r.status === "pending" ? (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={acting}
                  onClick={() => onAction(r.id, "on_hold", otherUserId)}
                >
                  <PauseCircle /> Hold
                </Button>
              ) : (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={acting}
                  onClick={() => onAction(r.id, "pending", otherUserId)}
                >
                  <RotateCcw /> Resume
                </Button>
              )}
            </>
          )}

          {/* Accepted means "we're talking", not "we're working" — the deal is
              agreed and the project created from inside the conversation. */}
          {r.status === "accepted" && (
            <Button
              variant={finished ? "surface" : "brand"}
              size="sm"
              disabled={acting}
              onClick={() => onOpenConversation(r.id, otherUserId)}
            >
              <MessageSquare /> {acting ? "…" : finished ? "View conversation" : "Open conversation"}
            </Button>
          )}

          {/* Declining is not permanent. The sender can reach out again —
              declining a request never creates a conversation, so a fresh
              request is the only way back in. */}
          {isSender && (r.status === "declined" || r.status === "cancelled") && (
            <ButtonLink href={`/dashboard/requests/new?to=${otherUserId}`} variant="brand" size="sm">
              <RotateCcw /> Send again
            </ButtonLink>
          )}

          {/* The one path back for a creator who declined and changed their
              mind. Creators can't initiate contact themselves (Discover is
              business-only), so without this a decline was terminal on their
              own side too — the sender could send a fresh request, but the
              creator who made the mistake had no way to undo it. */}
          {!isSender && r.status === "declined" && (
            <Button
              variant="surface"
              size="sm"
              disabled={acting}
              onClick={() => onAction(r.id, "pending", otherUserId)}
            >
              <RotateCcw /> {acting ? "…" : "Reopen"}
            </Button>
          )}

          {/* Report or block whoever sent / received this request (App Store 1.2). */}
          <ReportButton
            variant="icon"
            reportedId={otherUserId}
            reportedName={otherParty?.name || "this person"}
            context={{ kind: "request", requestId: r.id }}
          />
        </div>
      </Card>
    </Reveal>
  );
}
