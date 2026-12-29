"use client";

/** Everything on our side that is still waiting, the longest wait first. */
import Link from "next/link";
import { ArrowRight, CheckCircle2 } from "lucide-react";
import { useAdminData } from "@/lib/admin-store";
import { ago } from "@/components/dashboard/admin/kit";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

interface Item {
  key: string;
  label: string;
  hint: string;
  href: string;
  count: number | null;
  oldestAt: string | null;
}

/** Waiting longer than this is something left over, not something new. */
const LATE_DAYS = 3;
const daysSince = (at: string | null) => (at ? Math.floor((Date.now() - new Date(at).getTime()) / 86_400_000) : 0);

export function Attention() {
  const { data, error } = useAdminData<{ items: Item[] }>("/api/admin/todo");
  if (error && !data) return <p className="text-sm font-semibold text-danger">{error}</p>;
  if (!data) return <Skeleton className="h-32 w-full rounded-2xl" />;

  const open = data.items
    .filter((i) => i.count === null || i.count > 0)
    .sort((a, b) => daysSince(b.oldestAt) - daysSince(a.oldestAt));
  if (data.items.length === 0) return null;

  return (
    <section>
      <h2 className="mb-3 text-[0.9375rem] font-semibold text-content">Needs your attention</h2>
      {open.length === 0 ? (
        <Card className="flex items-center gap-3 p-5 text-sm text-content-soft">
          <CheckCircle2 className="size-5 text-ok" /> Nothing is waiting. Every queue is clear.
        </Card>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {open.map((i) => {
            const days = daysSince(i.oldestAt);
            const late = days >= LATE_DAYS;
            return (
              <Link key={i.key} href={i.href} className="group">
                <Card className={cn("flex h-full flex-col gap-2 p-4 transition-colors group-hover:border-brand", late && "border-warn/50")}>
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-3xl font-semibold tabular-nums text-content">{i.count ?? "?"}</span>
                    <ArrowRight className="size-4 text-content-muted transition-transform group-hover:translate-x-0.5 group-hover:text-brand" />
                  </div>
                  <div className="text-sm font-semibold text-content">{i.label}</div>
                  <div className="text-xs text-content-muted">{i.count === null ? "Could not count this one." : i.hint}</div>
                  {i.oldestAt && (
                    <Badge variant={late ? "warning" : "neutral"} size="sm" className="w-fit">
                      {days > 0 ? `Oldest ${ago(i.oldestAt)}` : "New today"}
                    </Badge>
                  )}
                </Card>
              </Link>
            );
          })}
        </div>
      )}
    </section>
  );
}
