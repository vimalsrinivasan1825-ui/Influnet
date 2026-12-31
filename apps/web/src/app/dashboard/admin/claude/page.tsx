"use client";

/**
 * Claude's access to Influnet: the on/off switch, how to connect, who is
 * connected, and what it asked for before. New requests are approved in the
 * control room.
 */

import { useCallback, useEffect, useState } from "react";
import { Bot, Copy, RefreshCw } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { Badge } from "@/components/ui/badge";
import { Button, ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { ASK_STATUS, type Ask } from "@/components/dashboard/admin/claude-requests";
import { DeveloperGate } from "@/components/dashboard/admin/developer-gate";
import { dateTime } from "@/components/dashboard/admin/kit";

interface Connection {
  id: string;
  app: "claude" | "this_computer";
  created_at: string;
  last_used_at: string | null;
  expires_at: string;
  ended_at: string | null;
  ended_reason: "removed" | "token_reused" | "code_reused" | null;
  person: { name: string | null } | null;
}
interface Data {
  enabled: boolean;
  address: string;
  connections: Connection[];
  requests: Ask[];
}

const when = (t: string | null) => (t ? dateTime(t) : "Never");
function connectionState(c: Connection) {
  if (c.ended_reason === "removed") return "Removed";
  if (c.ended_at) return "Ended for safety: its key was used twice";
  return new Date(c.expires_at) < new Date() ? "Expired" : null;
}

function Claude() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    const res = await apiFetch<Data>("/api/admin/mcp", { cache: "no-store" });
    if (!res.ok || !res.data) return setError(res.error || "Could not load this page");
    setData(res.data);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const send = async (key: string, path: string, method: string, body: unknown) => {
    setBusy(key);
    setError("");
    const res = await apiFetch(path, { method, body: JSON.stringify(body) });
    if (!res.ok) setError(res.error || "That did not work. Please try again.");
    await load();
    setBusy("");
  };

  if (!data) return error ? <p className="text-sm text-danger">{error}</p> : <Skeleton className="h-64 w-full rounded-2xl" />;

  const waiting = data.requests.filter((r) => r.status === "pending").length;
  const past = data.requests.filter((r) => r.status !== "pending");

  return (
    <div className="space-y-6">
      {error && (
        <p role="alert" className="rounded-xl border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-danger">
          {error}
        </p>
      )}

      {waiting > 0 && (
        <p className="flex flex-wrap items-center gap-3 text-sm text-content">
          Claude is waiting for you: {waiting} {waiting === 1 ? "request" : "requests"}.
          <ButtonLink href="/dashboard/admin/control" size="sm" variant="brand">Look at them</ButtonLink>
        </p>
      )}

      <Card className="p-5">
        <div className="flex flex-wrap items-center gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-bold text-content">Claude access is {data.enabled ? "on" : "off"}</h2>
            <p className="mt-1 text-sm text-content-soft">
              Claude can read the admin pages. Emails and phone numbers stay hidden. Turning this off stops every
              connection at once.
            </p>
          </div>
          <Button
            variant={data.enabled ? "outline" : "brand"}
            disabled={!!busy}
            onClick={() => send("switch", "/api/admin/mcp", "PATCH", { enabled: !data.enabled })}
          >
            {data.enabled ? "Turn off" : "Turn on"}
          </Button>
        </div>
        <div className="mt-4 border-t border-hairline pt-4 text-sm text-content-soft">
          <p>To connect: in Claude open Settings, Connectors, Add custom connector, and paste this address.</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <code className="break-all rounded-lg bg-muted px-2 py-1 text-content">{data.address}</code>
            <Button
              size="sm"
              variant="outline"
              onClick={() => navigator.clipboard.writeText(data.address).then(() => setCopied(true), () => setCopied(false))}
            >
              <Copy /> {copied ? "Copied" : "Copy"}
            </Button>
          </div>
        </div>
      </Card>

      <section>
        <h2 className="text-base font-bold text-content">Connections</h2>
        {data.connections.length === 0 && <p className="mt-2 text-sm text-content-muted">Nothing is connected.</p>}
        <ul className="mt-2 divide-y divide-hairline">
          {data.connections.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-3 py-3 text-sm">
              <div className="min-w-0 flex-1">
                <p className="font-medium text-content">
                  {c.app === "claude" ? "Claude" : "Claude Code on a computer"}, {c.person?.name ?? "a super admin"}
                </p>
                <p className="text-content-muted">
                  Connected {when(c.created_at)}. Last used {when(c.last_used_at)}.
                </p>
              </div>
              {connectionState(c) ? (
                <span className="text-content-muted">{connectionState(c)}</span>
              ) : (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!!busy}
                  onClick={() => send(c.id, "/api/admin/mcp", "DELETE", { connection_id: c.id })}
                >
                  Remove
                </Button>
              )}
            </li>
          ))}
        </ul>
      </section>

      {past.length > 0 && (
        <section>
          <h2 className="text-base font-bold text-content">Earlier requests</h2>
          <ul className="mt-2 divide-y divide-hairline">
            {past.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-3 py-3 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="text-content">{r.result ?? r.action.replaceAll("_", " ")}</p>
                  <p className="text-content-muted">{when(r.decided_at ?? r.created_at)}</p>
                </div>
                <Badge>{ASK_STATUS[r.status]}</Badge>
              </li>
            ))}
          </ul>
        </section>
      )}

      <Button variant="ghost" size="sm" onClick={() => void load()} disabled={!!busy}>
        <RefreshCw /> Refresh
      </Button>
    </div>
  );
}

export default function AdminClaudePage() {
  return (
    <DeveloperGate owner>
      <div className="admin-page">
        <PageHeader eyebrow="System" title="Claude" subtitle="Ask about Influnet from Claude, on your phone or computer" icon={<Bot />} />
        <Claude />
      </div>
    </DeveloperGate>
  );
}
