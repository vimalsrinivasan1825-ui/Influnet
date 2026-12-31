"use client";

/**
 * What Claude has asked to change. Approving here is the only way one of these
 * happens, and it runs with this person's own sign-in
 * (api/admin/mcp/actions/[id]). Kept apart from the team's normal approvals.
 */

import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { dateTime } from "@/components/dashboard/admin/kit";

export interface Ask {
  id: string;
  action: string;
  reason: string;
  status: "pending" | "running" | "done" | "failed" | "declined" | "expired";
  result: string | null;
  created_at: string;
  decided_at: string | null;
  about: { title: string; facts: [string, string][]; blocked?: string } | null;
}

export const ASK_STATUS: Record<Ask["status"], string> = {
  pending: "Waiting for you",
  running: "Running",
  done: "Done",
  failed: "Not done",
  declined: "Declined",
  expired: "Expired",
};

export function ClaudeRequests({ wanted }: { wanted: string | null }) {
  const [asks, setAsks] = useState<Ask[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    const res = await apiFetch<{ requests: Ask[] }>("/api/admin/mcp", { cache: "no-store" });
    if (!res.ok || !res.data) return setError(res.error || "Could not load what Claude asked for");
    setAsks(res.data.requests);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const decide = async (id: string, approve: boolean) => {
    setBusy(id);
    setError("");
    const res = await apiFetch<{ status: string; result: string | null }>(`/api/admin/mcp/actions/${id}`, {
      method: "POST",
      body: JSON.stringify({ approve }),
    });
    if (!res.ok) setError(res.error || "That did not work. Please try again.");
    else if (res.data?.status === "failed") setError(res.data.result || "Influnet refused this change.");
    await load();
    setBusy("");
  };

  const waiting = (asks ?? [])
    .filter((r) => r.status === "pending")
    .sort((a, b) => Number(b.id === wanted) - Number(a.id === wanted));
  const linked = wanted ? asks?.find((r) => r.id === wanted && r.status !== "pending") : undefined;

  return (
    <div className="space-y-3">
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      {linked && (
        <p className="text-sm text-content-soft">
          The request you opened: {ASK_STATUS[linked.status]}. {linked.result}
        </p>
      )}
      {asks && waiting.length === 0 && (
        <p className="text-sm text-content-muted">Nothing to approve. When Claude asks for a change, it shows here.</p>
      )}
      {waiting.map((r) => (
        <Card key={r.id} className={r.id === wanted ? "p-5 ring-2 ring-brand" : "p-5"}>
          <h3 className="font-semibold text-content">{r.about?.title ?? r.action}</h3>
          <dl className="mt-3 grid gap-x-4 gap-y-1.5 text-sm sm:grid-cols-[10rem_1fr]">
            {[...(r.about?.facts ?? []), ["Claude's reason", r.reason], ["Asked", dateTime(r.created_at)]].map(([label, value]) => (
              <div key={label} className="contents">
                <dt className="text-content-muted">{label}</dt>
                <dd className="whitespace-pre-wrap break-words text-content">{value}</dd>
              </div>
            ))}
          </dl>
          {r.about?.blocked && <p className="mt-3 text-sm text-warn">{r.about.blocked}</p>}
          <div className="mt-4 flex gap-2">
            <Button variant="brand" disabled={!!busy || !r.about || !!r.about.blocked} onClick={() => decide(r.id, true)}>
              {busy === r.id ? "Working…" : "Approve"}
            </Button>
            <Button variant="outline" disabled={!!busy} onClick={() => decide(r.id, false)}>
              Decline
            </Button>
          </div>
        </Card>
      ))}
    </div>
  );
}
