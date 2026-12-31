"use client";

/**
 * Everything an admin can do to one account, on their page and on Approvals.
 * Each action is confirmed with a reason, which goes to the audit log.
 */
import { useCallback, useEffect, useState } from "react";
import { Ban, BadgeCheck, BadgeX, KeyRound, LogOut, RotateCcw, ThumbsDown, Undo2, UserCheck } from "lucide-react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/api-client";
import { allows } from "@/lib/admin-access";
import { useAdminAccess } from "@/lib/hooks/use-admin-tier";
import { adminDataChanged } from "@/lib/admin-store";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SectionCard } from "@/components/ui/section-card";

interface Account {
  role: string;
  protected: boolean;
  suspension: { reason: string; by: string | null; ends_at: string | null; created_at: string } | null;
  history: { reason: string; by: string | null; created_at: string; ends_at: string | null; lifted_at: string | null }[];
  verified: { badge: boolean; removed: { reason: string; by: string | null; at: string } | null; paused_for_link: boolean };
}

interface Act {
  key: string;
  label: string;
  icon: React.ReactNode;
  /** What happens, in one line, above the reason box. */
  does: string;
  danger?: boolean;
  endDate?: boolean;
  run: (reason: string, endsAt: string | null) => Promise<{ ok: boolean; error?: string | null; data?: { note?: string } | null }>;
}

const day = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
/** The end of the picked day in India. */
const endOfDay = (date: string) => (date ? new Date(`${date}T23:59:00+05:30`).toISOString() : null);

const DECIDED = ["verified", "approved", "rejected", "needs_more_info"];

export function AccountControls({ userId, role, status, onChanged, bare }: {
  userId: string;
  role: "influencer" | "business_owner";
  /** The creator's verification status, or the brand's approval status. */
  status?: string | null;
  onChanged?: () => void;
  /** Inside a card that already has a frame and a title. */
  bare?: boolean;
}) {
  const { access } = useAdminAccess();
  const manageUsers = !!access && allows(access, "users", "manage");
  const decide = !!access && allows(access, "approvals", "manage");
  const [account, setAccount] = useState<Account | null>(null);
  const [open, setOpen] = useState<Act | null>(null);
  const [reason, setReason] = useState("");
  const [ends, setEnds] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await apiFetch<{ account: Account }>(`/api/admin/users/${userId}/account`);
    setAccount(res.ok && res.data ? res.data.account : null);
  }, [userId]);
  useEffect(() => { void load(); }, [load]);

  const onAccount = (action: string) => (why: string, endsAt: string | null) =>
    apiFetch<{ note?: string }>(`/api/admin/users/${userId}/account`, { method: "POST", body: JSON.stringify({ action, reason: why, ends_at: endsAt }) });
  const onDecision = (next: "in_review" | "rejected" | "approved") => (why: string) =>
    next === "in_review" || role === "influencer"
      ? apiFetch<{ note?: string }>("/api/admin/verifications", { method: "PATCH", body: JSON.stringify({ user_id: userId, status: next, notes: why }) })
      : apiFetch<{ note?: string }>("/api/admin/businesses", { method: "PATCH", body: JSON.stringify({ user_id: userId, approval_status: next, reason: why }) });

  if (account?.protected) return null;

  const acts: Act[] = [];
  if (account && manageUsers) {
    acts.push(account.suspension
      ? { key: "lift", label: "Lift suspension", icon: <UserCheck />, does: "They can use Influnet again straight away.", run: onAccount("lift") }
      : { key: "suspend", label: "Suspend", icon: <Ban />, danger: true, endDate: true, does: "Signs them out and stops them doing anything. Hidden from search and public pages. Projects and money are left as they are.", run: onAccount("suspend") });
    if (account.verified.badge) acts.push({ key: "remove_verified", label: "Remove Verified", icon: <BadgeX />, danger: true, does: "Takes the badge away. No automatic check can put it back.", run: onAccount("remove_verified") });
    if (account.verified.removed) acts.push({ key: "restore_verified", label: "Give Verified back", icon: <BadgeCheck />, does: "Only works if their proof still stands.", run: onAccount("restore_verified") });
  }
  if (decide && status && DECIDED.includes(status)) {
    acts.push({ key: "waiting", label: "Back to waiting", icon: <Undo2 />, does: "Puts them in the queue again to be decided. They are told.", run: onDecision("in_review") });
    if (role === "business_owner" && status === "rejected") acts.push({ key: "approve", label: "Approve", icon: <RotateCcw />, does: "Approves this business. They are told.", run: onDecision("approved") });
    if (status !== "rejected") acts.push({ key: "reject", label: "Reject", icon: <ThumbsDown />, danger: true, does: "Changes the decision to rejected. They are told.", run: onDecision("rejected") });
  }
  if (account && manageUsers) {
    acts.push(
      { key: "sign_out", label: "Sign out everywhere", icon: <LogOut />, does: "Ends every login on phones and browsers. They can sign in again.", run: onAccount("sign_out") },
      { key: "password_reset", label: "Send password reset", icon: <KeyRound />, does: "Sends the usual reset email to their address. Nobody here sees a password.", run: onAccount("password_reset") },
    );
  }
  if (!acts.length) return null;

  const confirm = async () => {
    if (!open) return;
    setBusy(true);
    const res = await open.run(reason.trim(), open.endDate ? endOfDay(ends) : null);
    setBusy(false);
    if (!res.ok) return void toast.error(res.error || "That did not work.");
    toast.success(res.data?.note || "Done.");
    setOpen(null);
    setReason("");
    setEnds("");
    adminDataChanged();
    void load();
    onChanged?.();
  };

  const s = account?.suspension;
  const removed = account?.verified.removed;
  const past = account?.history.filter((h) => h !== s) ?? [];
  const body = (
    <div className="space-y-3">
      {(s || removed || account?.verified.paused_for_link) && (
        <div className="space-y-2 text-sm">
          {s && <p className="rounded-xl bg-danger-soft px-4 py-3 text-danger"><b>Suspended {s.ends_at ? `until ${day(s.ends_at)}` : "with no end date"}.</b> {s.reason}{s.by ? ` (${s.by}, ${day(s.created_at)})` : ""}</p>}
          {removed && <p className="rounded-xl bg-warn-soft px-4 py-3 text-warn"><b>Verified removed by an admin.</b> {removed.reason}{removed.by ? ` (${removed.by}, ${day(removed.at)})` : ""}</p>}
          {account?.verified.paused_for_link && <p><Badge variant="info" size="sm">Paused: link missing</Badge> Their badge is paused because the Influnet link left their Instagram bio. It returns by itself.</p>}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {acts.map((a) => (
          <Button key={a.key} size="sm" variant="surface" className={a.danger ? "text-danger" : ""} aria-pressed={open?.key === a.key} onClick={() => { setOpen(open?.key === a.key ? null : a); setReason(""); setEnds(""); }}>
            {a.icon} {a.label}
          </Button>
        ))}
      </div>
      {open && (
        <form className="space-y-3 rounded-2xl border border-hairline bg-surface-muted p-4" onSubmit={(e) => { e.preventDefault(); void confirm(); }}>
          <p className="text-sm text-content">{open.does}</p>
          <label className="block text-xs font-semibold text-content-muted">
            Reason (kept in the audit log)
            <Input className="mt-1" autoFocus required minLength={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
          </label>
          {open.endDate && (
            <label className="block text-xs font-semibold text-content-muted">
              Ends at the end of this day (empty: until you lift it)
              <Input className="mt-1 sm:w-56" type="date" min={new Date().toISOString().slice(0, 10)} value={ends} onChange={(e) => setEnds(e.target.value)} />
            </label>
          )}
          <div className="flex gap-2">
            <Button type="submit" size="sm" variant={open.danger ? "destructive" : "brand"} disabled={busy || reason.trim().length < 3}>{busy ? "Working…" : open.label}</Button>
            <Button type="button" size="sm" variant="surface" onClick={() => setOpen(null)}>Cancel</Button>
          </div>
        </form>
      )}
      {past.length > 0 && !bare && (
        <ul className="space-y-1 text-xs text-content-muted">
          {past.map((h) => <li key={h.created_at}>Suspended {day(h.created_at)}: {h.reason}. {h.lifted_at ? `Lifted ${day(h.lifted_at)}.` : h.ends_at ? `Ended ${day(h.ends_at)}.` : ""}</li>)}
        </ul>
      )}
    </div>
  );
  return bare ? body : <SectionCard eyebrow="Account" title="Admin actions">{body}</SectionCard>;
}
