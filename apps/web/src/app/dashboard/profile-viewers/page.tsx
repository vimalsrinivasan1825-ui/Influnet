"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Eye, Lock, Sparkles } from "lucide-react";
import { linkViews, visitSourceLabel, type LinkVisitSummary } from "@influnet/core";
import { apiFetch } from "@/lib/api-client";
import { Avatar } from "@/components/ui/avatar";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { useEntitlements } from "@/lib/hooks/use-entitlements";

interface Viewer {
  businessId: string;
  role: "business_owner" | "influencer" | null;
  descriptor: string;
  name: string | null;
  username: string | null;
  avatarUrl: string | null;
  viewCount: number;
  lastViewedAt: string;
}

/** Described, never named — viewers past the plan's limit. */
interface HiddenViewer {
  key: string;
  role: "business_owner" | "influencer" | null;
  descriptor: string;
  viewCount: number;
  lastViewedAt: string;
}

interface Payload {
  viewers: Viewer[];
  hidden?: HiddenViewer[];
  total: number;
  shown: number;
  locked: number;
  /** People without an account: counted, never named. */
  visits?: LinkVisitSummary | null;
}

function timeAgo(iso: string): string {
  const d = Date.now() - Date.parse(iso);
  const days = Math.floor(d / 86_400_000);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 30) return `${days}d ago`;
  const months = Math.floor(days / 30);
  return months === 1 ? "1mo ago" : `${months}mo ago`;
}

function LinkVisits({ visits }: { visits: LinkVisitSummary }) {
  const { total, members, guests } = linkViews(visits);
  return (
    <Card className="flex flex-col gap-4 p-5">
      <div>
        <p className="text-3xl font-semibold tabular-nums text-content">{total.toLocaleString("en-IN")}</p>
        <p className="text-xs text-content-muted">
          {total === 1 ? "view" : "views"} in the last {visits.window_days} days: {members} on Influnet, {guests} without an account
        </p>
      </div>
      {visits.guests > 0 && (
        <>
          <div className="flex flex-col gap-2.5 border-t border-hairline pt-4">
            <p className="text-sm font-bold text-content">Where they came from</p>
            {visits.sources.map((s) => (
              <div key={s.source} className="flex items-center gap-3 text-xs">
                <span className="w-32 shrink-0 font-semibold text-content-soft">{visitSourceLabel(s.source)}</span>
                <span className="h-2 flex-1 overflow-hidden rounded-full bg-surface-muted">
                  <span className="block h-full rounded-full bg-info" style={{ width: `${Math.max((s.visitors / visits.guests) * 100, 3)}%` }} />
                </span>
                <span className="w-8 shrink-0 text-right font-bold tabular-nums text-content">{s.visitors}</span>
              </div>
            ))}
          </div>
          <div className="flex flex-col gap-2 border-t border-hairline pt-4">
            <p className="text-sm font-bold text-content">Latest visitors without an account</p>
            <p className="text-xs text-content-muted">They were not signed in, so we cannot know their name.</p>
            {visits.recent.slice(0, 8).map((r, i) => (
              <p key={`${r.seen_at}-${i}`} className="flex justify-between gap-3 text-xs">
                <span className="font-semibold text-content">
                  {r.source === "direct" || r.source === "unknown" ? "Someone" : `Someone from ${visitSourceLabel(r.source)}`}
                </span>
                <span className="shrink-0 text-content-muted">
                  {[r.device, r.opens > 1 ? `${r.opens} views` : null, timeAgo(r.seen_at)].filter(Boolean).join(" · ")}
                </span>
              </p>
            ))}
          </div>
        </>
      )}
    </Card>
  );
}

export default function ProfileViewersPage() {
  const [data, setData] = useState<Payload | null>(null);
  const [loading, setLoading] = useState(true);
  const { isPro } = useEntitlements();

  useEffect(() => {
    void (async () => {
      const res = await apiFetch<Payload>("/api/profile/viewers");
      if (res.ok && res.data) setData(res.data);
      setLoading(false);
    })();
  }, []);

  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-6 sm:px-6">
      <PageHeader
        title="Who viewed your profile"
        subtitle="Everyone who opened your profile link, with or without an Influnet account."
      />

      {loading ? (
        <div className="mt-4 flex flex-col gap-2">
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-full" />
        </div>
      ) : !data || (data.total === 0 && !data.visits?.guests) ? (
        <EmptyState
          icon={<Eye className="size-6" />}
          title="No profile views yet"
          description="Share your link. Everyone who opens it is counted here."
        />
      ) : (
        <div className="mt-4 flex flex-col gap-2">
          {data.visits && <LinkVisits visits={data.visits} />}
          {data.visits && data.total > 0 && <h2 className="mt-3 text-sm font-bold text-content">On Influnet</h2>}
          {data.viewers.map((v) => (
            <Card key={v.businessId} className="flex items-center gap-3 p-3">
              <Avatar name={v.name} src={v.avatarUrl} size="sm" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-bold text-content">
                  {v.name ?? v.descriptor}
                </p>
                <p className="truncate text-xs text-content-muted">
                  {v.username ? `@${v.username} · ` : ""}
                  {timeAgo(v.lastViewedAt)}
                  {v.viewCount > 1 ? ` · viewed ${v.viewCount}×` : ""}
                </p>
              </div>
              {v.username && (
                <Link
                  // Brands live under /b/, creators at the root.
                  href={v.role === "business_owner" ? `/b/${v.username}` : `/${v.username}`}
                  className="shrink-0 text-xs font-semibold text-brand hover:underline"
                >
                  View
                </Link>
              )}
            </Card>
          ))}

          {(data.hidden ?? []).map((h) => (
            <Card key={h.key} className="flex items-center gap-3 p-3">
              <span className="grid size-8 shrink-0 place-items-center rounded-full bg-surface-muted text-content-muted">
                <Lock className="size-3.5" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-bold text-content">{h.descriptor}</p>
                <p className="truncate text-xs text-content-muted">
                  {timeAgo(h.lastViewedAt)}
                  {h.viewCount > 1 ? ` · viewed ${h.viewCount}×` : ""}
                </p>
              </div>
            </Card>
          ))}

          {data.locked > 0 && (
            <Card className="flex items-center gap-3 border-dashed p-4">
              <span className="grid size-9 shrink-0 place-items-center rounded-full bg-surface-muted text-content-muted">
                <Lock className="size-4" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold text-content">
                  {data.locked} more {data.locked === 1 ? "person" : "people"} viewed your profile
                </p>
                <p className="text-xs text-content-muted">
                  Free names your {data.shown} most recent viewers. Upgrade to see who the rest are.
                </p>
              </div>
              {!isPro && (
                <Link
                  href="/dashboard/billing"
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-gradient-to-r from-[#E0A526] to-[#C98C13] px-3 py-1.5 text-xs font-bold text-white"
                >
                  <Sparkles className="size-3" /> Upgrade
                </Link>
              )}
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
