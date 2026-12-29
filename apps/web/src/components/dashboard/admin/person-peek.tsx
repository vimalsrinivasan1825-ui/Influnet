"use client";

/**
 * One person, in a card over the screen you are on. Closing it leaves the list,
 * its filters and your place in it exactly as they were.
 */
import * as React from "react";
import { usePathname } from "next/navigation";
import { toast } from "sonner";
import { BadgeCheck, ExternalLink, Loader2, X } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { allows } from "@/lib/admin-access";
import { publicProfileUrl } from "@/lib/site";
import { adminDataChanged, useAdminData } from "@/lib/admin-store";
import { useAdminAccess } from "@/lib/hooks/use-admin-tier";
import { dateOnly, dateTime, nf, prettyStage, rupees } from "@/components/dashboard/admin/kit";
import { Linked } from "@/components/dashboard/admin/linked";
import { UserReviewCard } from "@/components/dashboard/admin/verification-queue";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button, ButtonLink } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

const PERSON_HREF = /^\/dashboard\/admin\/users\/([0-9a-f-]{36})(?:\?.*)?$/i;

const PeekContext = React.createContext<((id: string) => void) | null>(null);
export const usePeek = () => React.useContext(PeekContext);

export function PeekProvider({ children }: { children: React.ReactNode }) {
  const [id, setId] = React.useState<string | null>(null);
  const pathname = usePathname();
  React.useEffect(() => setId(null), [pathname]);
  return (
    <PeekContext.Provider value={setId}>
      {/* Every plain click on a link to a person opens the card instead of leaving
          the screen. ⌘-click and "open in new tab" still give the full page. */}
      <div
        className="contents"
        onClickCapture={(e) => {
          if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
          const link = (e.target as HTMLElement).closest("a");
          if (!link || link.target === "_blank") return;
          const person = PERSON_HREF.exec(link.getAttribute("href") ?? "");
          if (!person) return;
          e.preventDefault();
          e.stopPropagation();
          setId(person[1]);
        }}
      >
        {children}
      </div>
      {id && <PeekDialog key={id} id={id} onClose={() => setId(null)} />}
    </PeekContext.Provider>
  );
}

function PeekDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const ref = React.useRef<HTMLDialogElement>(null);
  // showModal() gives focus trapping, Esc and focus return without a library.
  React.useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);
  const { data, error, reload } = useAdminData<any>(`/api/admin/users/${id}`);
  const { access } = useAdminAccess();
  const [verifying, setVerifying] = React.useState(false);
  const u = data?.user;
  const pending = u?.role === "business_owner" && u.approval_status === "pending_review";
  const proven = data?.socialClaims?.some((c: any) => c.status === "verified");
  // Never asked, so no request card below would offer it.
  const canVerifyUnasked =
    u?.role === "influencer" && (u.verification_status ?? "unverified") === "unverified" && proven && !!access && allows(access, "approvals", "manage");

  async function verify() {
    setVerifying(true);
    const res = await apiFetch("/api/admin/verifications", { method: "PATCH", body: JSON.stringify({ user_id: id, status: "verified" }) });
    setVerifying(false);
    if (!res.ok) return void toast.error(res.error || "Could not verify this creator");
    toast.success("Verified. They have been told.");
    adminDataChanged();
  }

  const projects: any[] = data?.projects ?? [];
  const requests: any[] = data?.requests ?? [];
  const socials = data?.socials;

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      // A click on the dimmed area is a click on the dialog element itself.
      onClick={(e) => e.target === e.currentTarget && onClose()}
      aria-label={u?.name ? `About ${u.name}` : "About this person"}
      className="m-auto max-h-[88vh] w-[min(46rem,94vw)] overflow-hidden rounded-2xl border border-hairline bg-surface-card p-0 text-content shadow-[var(--shadow-pop)] backdrop:bg-black/50 open:flex open:flex-col"
    >
      <div className="flex items-start gap-3 border-b border-hairline p-5">
        <Avatar name={u?.name} size="lg" square />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-lg font-bold">{u ? u.name || "Unnamed" : "Loading…"}</h2>
          {u && (
            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-sm text-content-soft">
              <Badge variant={u.role === "influencer" ? "info" : "brand"} size="sm">
                {u.role === "influencer" ? "Creator" : u.role === "business_owner" ? "Business" : "Team"}
              </Badge>
              {u.verified_badge && <Badge variant="success" size="sm"><BadgeCheck className="size-3" /> Verified</Badge>}
              {pending && <Badge variant="warning" size="sm">Waiting for approval</Badge>}
              {u.is_test_user && <Badge variant="warning" size="sm">Test account</Badge>}
              <span>{u.company_name || (u.username ? `@${u.username}` : "")}</span>
            </div>
          )}
        </div>
        <button type="button" onClick={onClose} aria-label="Close" className="rounded-lg p-2 text-content-muted hover:bg-surface-muted hover:text-content">
          <X className="size-5" />
        </button>
      </div>

      <div className="flex min-h-0 flex-col gap-5 overflow-y-auto p-5 text-sm">
        {error && !data ? (
          <p className="font-semibold text-danger">{error}</p>
        ) : !u ? (
          <>
            <Skeleton className="h-20 w-full rounded-xl" />
            <Skeleton className="h-40 w-full rounded-xl" />
          </>
        ) : (
          <>
            <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
              <Fact label="Email"><Linked field="email" value={u.email} /></Fact>
              <Fact label="Phone"><Linked field="phone" value={u.phone} /></Fact>
              <Fact label="Location">{u.location || "—"}</Fact>
              <Fact label="Joined">{dateOnly(u.created_at)}</Fact>
              <Fact label="Last seen">{u.last_seen_at ? dateTime(u.last_seen_at) : "Never"}</Fact>
              {u.website && <Fact label="Website"><Linked field="website" value={u.website} /></Fact>}
              {u.business_industry && <Fact label="Industry">{u.business_industry}</Fact>}
              {u.niche?.length > 0 && <Fact label="Niche">{u.niche.join(", ")}</Fact>}
              {u.username && <Fact label="Public profile"><Linked field="link" value={publicProfileUrl(u.username)} /></Fact>}
              {socials?.instagram_handle && (
                <Fact label="Instagram">
                  <Linked field="link" value={`https://instagram.com/${String(socials.instagram_handle).replace(/^@/, "")}`} />
                  {socials.instagram_followers != null && <span className="block text-content-muted">{nf.format(socials.instagram_followers)} followers</span>}
                </Fact>
              )}
              {u.role === "influencer" && data.socialClaims && (
                <Fact label="Handle ownership">{proven ? "Proven" : "Not proven yet"}</Fact>
              )}
            </dl>

            {u.role !== "admin" && <UserReviewCard userId={id} businessPending={pending} onDecided={() => { adminDataChanged(); void reload(); }} />}
            {canVerifyUnasked && (
              <Button onClick={verify} disabled={verifying} className="w-fit">
                {verifying ? <Loader2 className="animate-spin" /> : <BadgeCheck />} Verify this creator
              </Button>
            )}

            <div className="grid grid-cols-3 gap-2">
              <Count label="Projects" value={projects.length} />
              <Count label="Requests" value={requests.length} />
              <Count label="Support tickets" value={data.supportTickets?.length ?? "—"} />
            </div>

            {projects.length > 0 && (
              <div>
                <h3 className="mb-2 font-semibold">Latest projects</h3>
                <ul className="flex flex-col divide-y divide-hairline rounded-xl border border-hairline">
                  {projects.slice(0, 5).map((p) => (
                    <li key={p.id} className="flex items-center justify-between gap-3 px-3 py-2.5">
                      <span className="min-w-0 truncate">{p.title}</span>
                      <span className="shrink-0 text-content-muted">
                        {prettyStage(p.current_stage)}
                        {Number(p.budget) > 0 && ` · ${rupees(Number(p.budget) * 100)}`}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
      </div>

      <div className="flex justify-end gap-2 border-t border-hairline p-4">
        <Button variant="surface" size="sm" onClick={onClose}>Close</Button>
        <ButtonLink href={`/dashboard/admin/users/${id}`} target="_blank" variant="brand" size="sm">
          More details <ExternalLink />
        </ButtonLink>
      </div>
    </dialog>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs font-semibold text-content-muted">{label}</dt>
      <dd className="[overflow-wrap:anywhere]">{children}</dd>
    </div>
  );
}

function Count({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="rounded-xl border border-hairline bg-surface-muted px-3 py-2.5">
      <div className="text-xl font-semibold tabular-nums">{value}</div>
      <div className="text-xs text-content-muted">{label}</div>
    </div>
  );
}
