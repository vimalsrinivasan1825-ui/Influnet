"use client";

/** Every social account on one page: followers, growth and recent posts. The website's twin of the app's "Your socials". */
import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, AtSign, ExternalLink, Eye, Heart, MessageCircle, RefreshCw } from "lucide-react";
import { shortCount, type SocialAnalyticsAccount } from "@influnet/core";
import { apiFetch } from "@/lib/api-client";
import { PlatformMark } from "@/components/dashboard/platform-mark";
import { Button, ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Skeleton } from "@/components/ui/skeleton";

interface Payload {
  accounts: SocialAnalyticsAccount[];
  total_followers: number | null;
}

const date = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short" });

export default function SocialsPage() {
  const [data, setData] = useState<Payload | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await apiFetch<Payload>("/api/profile/social-analytics");
    if (res.ok && res.data) setData(res.data);
    else setError(res.error || "Could not load your social numbers");
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 px-4 py-6 sm:px-6">
      <PageHeader
        title="Your socials"
        subtitle={
          data?.accounts.length
            ? `${data.total_followers != null ? `${shortCount(data.total_followers)} followers across ` : ""}${data.accounts.length} ${data.accounts.length === 1 ? "account" : "accounts"}`
            : "Followers and recent posts from every account, in one place."
        }
      />
      {error && !data ? (
        <p className="flex items-center gap-2 rounded-xl bg-danger-soft p-4 text-sm font-semibold text-danger">
          <AlertTriangle className="size-4" /> {error}
        </p>
      ) : !data ? (
        <>
          <Skeleton className="h-64 w-full rounded-2xl" />
          <Skeleton className="h-64 w-full rounded-2xl" />
        </>
      ) : data.accounts.length === 0 ? (
        <Card>
          <EmptyState icon={<AtSign />} title="No accounts connected" description="Connect Instagram, YouTube and more to see followers and recent posts here." />
        </Card>
      ) : (
        data.accounts.map((a) => <Account key={a.platform} account={a} onUpdated={load} />)
      )}
      {data && (
        <ButtonLink href="/dashboard/settings#social-accounts" variant="surface" size="sm" className="self-start">
          Add or change accounts
        </ButtonLink>
      )}
    </div>
  );
}

function Account({ account: a, onUpdated }: { account: SocialAnalyticsAccount; onUpdated: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function update() {
    setBusy(true);
    setProblem(null);
    const res = await apiFetch<{ counted?: boolean }>("/api/profile/socials", { method: "POST", body: JSON.stringify({ platform: a.platform }) });
    if (!res.ok) setProblem(res.error || "Something went wrong. Please try again.");
    else if (!res.data?.counted) setProblem(`We couldn't read ${a.label} just now. Please try again later.`);
    else await onUpdated();
    setBusy(false);
  }

  const video = a.platform === "youtube";
  const change = a.growth?.change ?? 0;
  const stats = [
    { label: a.unit, value: a.followers != null ? shortCount(a.followers) : "--" },
    { label: video ? "videos" : "posts", value: a.posts_count != null ? shortCount(a.posts_count) : null },
    { label: "avg views", value: a.avg_views != null ? shortCount(a.avg_views) : null },
    { label: "avg likes", value: a.avg_likes != null ? shortCount(a.avg_likes) : null },
    { label: "engagement", value: a.engagement_rate != null ? `${a.engagement_rate}%` : null },
  ].filter((s) => s.value !== null);

  return (
    <Card className="flex flex-col gap-4 p-5">
      <div className="flex flex-wrap items-center gap-3">
        <PlatformMark platform={a.platform} size={36} />
        <div className="min-w-0 flex-1">
          <p className="text-base font-semibold text-content">{a.label}</p>
          {a.url ? (
            <a href={a.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs text-content-soft hover:text-brand">
              {a.handle} <ExternalLink className="size-3" />
            </a>
          ) : (
            <p className="text-xs text-content-soft">{a.handle}</p>
          )}
        </div>
        {a.verified ? (
          <Button variant="surface" size="sm" disabled={busy} onClick={() => void update()}>
            <RefreshCw className={busy ? "animate-spin" : undefined} /> {busy ? "Reading" : "Update numbers"}
          </Button>
        ) : (
          <ButtonLink href="/dashboard/settings#social-accounts" variant="brand" size="sm">Verify to update</ButtonLink>
        )}
      </div>
      {problem && <p className="text-xs font-semibold text-danger">{problem}</p>}

      <div className="flex flex-wrap gap-x-8 gap-y-3">
        {stats.map((s) => (
          <div key={s.label}>
            <p className="text-2xl font-semibold tabular-nums text-content">{s.value}</p>
            <p className="text-xs text-content-muted">{s.label}</p>
          </div>
        ))}
      </div>
      <p className="text-xs text-content-muted">
        {a.source === "self"
          ? "Follower count added by you"
          : a.growth
            ? `${change === 0 ? "No change" : `${change > 0 ? "Up" : "Down"} ${shortCount(Math.abs(change))}`} since ${date(a.growth.since)}`
            : "Growth shows after a second day of numbers"}
        {a.fetched_at ? ` · Updated ${date(a.fetched_at)}` : ""}
      </p>

      {a.posts.length > 0 && (
        <div className="flex gap-3 overflow-x-auto pb-1">
          {a.posts.map((p) => (
            <a key={p.url} href={p.url} target="_blank" rel="noopener noreferrer" className={video ? "w-52 shrink-0" : "w-36 shrink-0"}>
              <span className={`flex items-center justify-center overflow-hidden rounded-xl bg-surface-muted ${video ? "aspect-video" : "aspect-[4/5]"}`}>
                {p.thumb ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={p.thumb} alt="" loading="lazy" className="size-full object-cover" />
                ) : (
                  <PlatformMark platform={a.platform} size={28} />
                )}
              </span>
              {p.title && <span className="mt-1.5 line-clamp-2 text-xs font-semibold text-content">{p.title}</span>}
              <span className="mt-1 flex flex-wrap gap-2.5 text-xs font-semibold text-content-soft">
                {p.views != null && <span className="inline-flex items-center gap-1"><Eye className="size-3" aria-label="Views" /> {shortCount(p.views)}</span>}
                {p.likes != null && <span className="inline-flex items-center gap-1"><Heart className="size-3" aria-label="Likes" /> {shortCount(p.likes)}</span>}
                {p.comments != null && <span className="inline-flex items-center gap-1"><MessageCircle className="size-3" aria-label="Comments" /> {shortCount(p.comments)}</span>}
              </span>
            </a>
          ))}
        </div>
      )}
    </Card>
  );
}
