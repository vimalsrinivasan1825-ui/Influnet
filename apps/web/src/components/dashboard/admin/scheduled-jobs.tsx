"use client";

/**
 * The scheduled jobs card on System health: when each one last did its work, why
 * it is not doing it, and the switches for the daily ones (migration 251).
 */

import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "@/lib/api-client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SectionCard } from "@/components/ui/section-card";

type Mode = "off" | "dry_run" | "on";

interface Job {
  job: string;
  name: string;
  state: "ok" | "off" | "waiting" | "late" | "failing" | "blocked";
  last_ok_at: string | null;
  reason: string;
  mode: Mode | null;
  last_run: { status: string; mode: string | null; created_at: string; counts: Record<string, unknown> | null } | null;
}

interface Jobs {
  available: boolean;
  jobs: Job[];
  address: { saved: string | null; here: string };
}

const TONE = { ok: "success", off: "outline", waiting: "neutral", late: "warning", failing: "danger", blocked: "danger" } as const;

/** What switching a job on does, said before it happens. */
const WARNING: Record<string, string> = {
  cleanup: "Turn clean-up on? From tonight it deletes old rows for good. Dry run first shows how many.",
  digest: "Turn the daily summary email on? Every super admin gets one each morning.",
  reminders: "Turn reminders on? People who are due get a notification, and Pro renewals also an email.",
  services: "Turn the service summary on? Every morning it posts to the team's Teams channel and emails the addresses set on the server.",
};

const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" }) : "never";

const counts = (c: Record<string, unknown> | null) =>
  Object.entries(c ?? {})
    .filter(([, v]) => typeof v !== "object")
    .map(([k, v]) => `${k.replaceAll("_", " ")} ${String(v)}`)
    .join(" · ");

export function ScheduledJobs() {
  const [data, setData] = useState<Jobs | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await apiFetch<Jobs>("/api/admin/health/jobs");
    if (res.ok && res.data) {
      setData(res.data);
      setError("");
    } else {
      setError(res.error || "Could not read the scheduled jobs");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const send = async (method: "POST" | "PATCH", body: object) => {
    setBusy(true);
    const res = await apiFetch("/api/admin/health/jobs", { method, body: JSON.stringify(body) });
    await load();
    if (!res.ok) setError(res.error || "That did not save");
    setBusy(false);
  };

  const connect = () => {
    if (!data) return;
    const { here, saved } = data.address;
    if (window.confirm(`Save ${here} as the address the database timer calls?${saved ? ` It replaces ${saved}.` : ""}`)) {
      void send("POST", { address: here });
    }
  };

  const change = (job: Job, mode: Mode) => {
    if (mode === "on" && !window.confirm(WARNING[job.job] ?? "Turn this on?")) return;
    void send("PATCH", { job: job.job, mode });
  };

  return (
    <SectionCard eyebrow="What really ran, not what was scheduled" title="Scheduled jobs">
      {error && <p className="mb-3 text-sm font-semibold text-danger">{error}</p>}
      {!data ? (
        !error && <p className="text-sm text-content-muted">Loading…</p>
      ) : !data.available ? (
        <p className="text-sm text-content-muted">Migration 251 is not applied here yet.</p>
      ) : (
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-hairline px-3 py-2">
            <p className="text-sm text-content">
              The timer calls <strong className="break-all">{data.address.saved ?? "no address yet"}</strong>
            </p>
            {data.address.saved !== data.address.here && (
              <Button size="sm" variant="surface" onClick={connect} disabled={busy}>
                Connect timer
              </Button>
            )}
          </div>
          {data.jobs.map((j) => (
            <div key={j.job} className="flex flex-col gap-1 rounded-xl border border-hairline px-3 py-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-sm font-semibold text-content">
                  <Badge variant={TONE[j.state]} size="sm">
                    {j.state}
                  </Badge>
                  {j.name}
                </span>
                {j.mode && (
                  <select
                    aria-label={`${j.name}: mode`}
                    className="rounded-lg border border-hairline bg-surface px-2 py-1 text-xs font-semibold text-content"
                    value={j.mode}
                    disabled={busy}
                    onChange={(e) => change(j, e.target.value as Mode)}
                  >
                    <option value="off">Off</option>
                    <option value="dry_run">Dry run</option>
                    <option value="on">On</option>
                  </select>
                )}
              </div>
              <p className="text-xs text-content-soft">{j.reason}</p>
              <p className="text-xs text-content-muted">
                Last good run {when(j.last_ok_at)}
                {j.last_run?.counts ? ` · ${counts(j.last_run.counts)}` : ""}
              </p>
            </div>
          ))}
        </div>
      )}
    </SectionCard>
  );
}
