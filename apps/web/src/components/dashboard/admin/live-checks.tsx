"use client";

/**
 * Every outside service, website, server, build and timed job, asked when
 * the control room opens or "Check now" is pressed. Not part of the page's own
 * refresh: these are calls to other companies.
 */

import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "@/lib/api-client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { dateTime } from "@/components/dashboard/admin/kit";
import type { LiveChecks as Answer } from "@/lib/service-summary/live";
import type { Row } from "@/lib/service-summary/readers";

const STATE = {
  working: ["Working", "success"],
  problem: ["Problem", "danger"],
  could_not_check: ["Could not check", "warning"],
  not_set_up: ["Not set up here", "neutral"],
  off: ["Off", "outline"],
} as const;
const JOB = {
  ok: ["Working", "success"],
  off: ["Off", "outline"],
  waiting: ["Waiting", "neutral"],
  late: ["Late", "warning"],
  failing: ["Failing", "danger"],
  blocked: ["Blocked", "danger"],
} as const;

interface Job { job: string; name: string; state: keyof typeof JOB; reason: string | null; last_ok_at: string | null }
interface Line { key: string; name: string; badge: readonly [string, "success" | "danger" | "warning" | "neutral" | "outline"]; lines: string[] }

const service = (r: Row): Line => ({
  key: r.key,
  name: r.name,
  badge: r.advice === "now" ? ["Recharge now", "danger"] : r.advice === "soon" && r.state === "working" ? ["Recharge soon", "warning"] : STATE[r.state],
  lines: [
    [r.left && `Left: ${r.left}`, r.spent && `Used: ${r.spent}`, r.lasts && `Lasts: ${r.lasts}`].filter(Boolean).join(". "),
    r.note ?? "",
  ].filter(Boolean),
});
const job = (j: Job): Line => ({
  key: j.job,
  name: j.name,
  badge: JOB[j.state],
  lines: [j.state === "ok" ? "" : j.reason ?? "", j.last_ok_at ? `Last worked ${dateTime(j.last_ok_at)}.` : ""].filter(Boolean),
});

function Group({ title, lines }: { title: string; lines: Line[] }) {
  if (!lines.length) return null;
  return (
    <div>
      <h3 className="mb-2 text-sm font-semibold text-content">{title}</h3>
      <Card className="divide-y divide-hairline p-0">
        {lines.map((l) => (
          <div key={l.key} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 px-4 py-3 text-sm">
            <div className="min-w-0 flex-1 basis-64">
              <p className="font-medium text-content">{l.name}</p>
              {l.lines.map((text) => (
                <p key={text} className="mt-0.5 break-words text-content-soft">{text}</p>
              ))}
            </div>
            <Badge variant={l.badge[1]}>{l.badge[0]}</Badge>
          </div>
        ))}
      </Card>
    </div>
  );
}

export function LiveChecks() {
  const [data, setData] = useState<Answer | null>(null);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);

  const check = useCallback(async () => {
    setBusy(true);
    // A dropped connection throws; the button must still come back.
    const ask = <T,>(path: string) => apiFetch<T>(path, { cache: "no-store" }).catch(() => null);
    const [live, timed] = await Promise.all([ask<Answer>("/api/admin/control/checks"), ask<{ jobs: Job[] }>("/api/admin/health/jobs")]);
    if (live?.data?.services) setData(live.data);
    if (timed?.data?.jobs) setJobs(timed.data.jobs);
    setError([live?.ok ? "" : live?.error || "Could not check the services.", timed?.ok ? "" : "Could not read the timed jobs."].filter(Boolean).join(" "));
    setBusy(false);
  }, []);
  useEffect(() => {
    void check();
  }, [check]);

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-content">Services</h2>
          <p className="mt-0.5 text-sm text-content-muted">
            {data ? `Checked ${dateTime(data.checked_at)}.` : busy ? "Asking each one now. This can take up to half a minute." : "Not checked yet."}
          </p>
        </div>
        <Button size="sm" variant="outline" disabled={busy} onClick={() => void check()}>{busy ? "Checking" : "Check now"}</Button>
      </div>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      {!data && busy && <Skeleton className="h-64 w-full rounded-xl" />}
      {data && (
        <>
          <Group title="Outside services" lines={data.services.map(service)} />
          <Group title="Websites" lines={data.sites.map(service)} />
          <Group title="Servers" lines={data.servers.map(service)} />
          <Group title="Builds" lines={data.builds.map(service)} />
        </>
      )}
      <Group title="Timed jobs" lines={jobs.map(job)} />
    </section>
  );
}
