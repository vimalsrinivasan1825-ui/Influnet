"use client";

/** Phones and browsers signed in to this account, run by the account's owner. */
import { useEffect, useState } from "react";
import Link from "next/link";
import { formatDistanceToNow } from "date-fns";
import { Loader2, Monitor, Pencil, Smartphone } from "lucide-react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/api-client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SectionCard } from "@/components/ui/section-card";
import { Skeleton } from "@/components/ui/skeleton";

interface Session {
  session_id: string;
  surface: "mobile" | "web";
  platform: string;
  app_version: string | null;
  device: string | null;
  label: string | null;
  signed_in_at: string;
  last_seen_at: string;
  is_current: boolean;
}
interface Access {
  limits: { mobile: number; web: number; source: "standard" | "pro" | "granted"; enforced: boolean; expires_at: string | null };
  sessions: Session[];
}

const count = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;
const nameOf = (s: Session) => s.label || s.device || (s.surface === "mobile" ? "Phone" : "Browser");

export function DevicesPanel({ canUpgrade }: { canUpgrade: boolean }) {
  const [data, setData] = useState<Access | null>(null);
  const [error, setError] = useState("");
  const [renaming, setRenaming] = useState<string | null>(null);
  const [label, setLabel] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  const load = async () => {
    setError("");
    const res = await apiFetch<Access>("/api/access");
    if (res.ok && res.data) setData(res.data);
    else setError(res.error || "Could not load your devices");
  };
  useEffect(() => {
    void load();
  }, []);

  const rename = async (id: string) => {
    setBusy(id);
    const res = await apiFetch("/api/access", { method: "PATCH", body: JSON.stringify({ session_id: id, label }) });
    setBusy(null);
    if (!res.ok) return void toast.error(res.error || "Could not rename that device");
    setRenaming(null);
    void load();
  };

  const signOut = async (s: Session) => {
    if (!window.confirm(`Sign out ${nameOf(s)}? Whoever is using it will need the password to get back in.`)) return;
    setBusy(s.session_id);
    const res = await apiFetch("/api/access", { method: "DELETE", body: JSON.stringify({ session_id: s.session_id }) });
    setBusy(null);
    if (!res.ok) return void toast.error(res.error || "Could not sign that device out");
    toast.success(`${nameOf(s)} was signed out`);
    void load();
  };

  const l = data?.limits;
  return (
    <SectionCard eyebrow="Access" title="Devices">
      {error ? (
        <div className="flex items-center justify-between gap-3 text-sm font-semibold text-danger">
          {error}
          <Button variant="surface" size="sm" onClick={load}>Try again</Button>
        </div>
      ) : !data || !l ? (
        <Skeleton className="h-24 w-full rounded-xl" />
      ) : (
        <div className="flex flex-col gap-4">
          <p className="text-sm text-content-soft">
            {l.enforced ? (
              <>
                Your account can be open on <strong className="text-content">{count(l.mobile, "phone")}</strong> and{" "}
                <strong className="text-content">{count(l.web, "browser")}</strong> at the same time. Signing in on one
                more signs out the oldest.
              </>
            ) : (
              <>Everywhere your account is signed in. Sign out anything you don&apos;t recognise.</>
            )}
            {l.source === "granted" && " Influnet set this for you."}
            {l.enforced && canUpgrade && l.source === "standard" && (
              <>
                {" "}
                <Link href="/dashboard/billing" className="font-semibold text-brand hover:text-brand-strong">
                  Get more with Pro
                </Link>
              </>
            )}
          </p>
          <ul className="flex flex-col divide-y divide-hairline">
            {data.sessions.map((s) => {
              const Icon = s.surface === "mobile" ? Smartphone : Monitor;
              return (
                <li key={s.session_id} className="flex flex-wrap items-center gap-3 py-3">
                  <Icon className="size-5 shrink-0 text-content-muted" />
                  {renaming === s.session_id ? (
                    <form
                      className="flex min-w-0 flex-1 gap-2"
                      onSubmit={(e) => {
                        e.preventDefault();
                        void rename(s.session_id);
                      }}
                    >
                      <Input autoFocus maxLength={40} value={label} onChange={(e) => setLabel(e.target.value)} aria-label="Device name" placeholder="e.g. Priya's phone" />
                      <Button type="submit" variant="brand" disabled={busy === s.session_id}>Save</Button>
                      <Button type="button" variant="surface" onClick={() => setRenaming(null)}>Cancel</Button>
                    </form>
                  ) : (
                    <>
                      <div className="min-w-0 flex-1">
                        <p className="flex items-center gap-2 text-sm font-semibold text-content">
                          <span className="truncate">{nameOf(s)}</span>
                          {s.is_current && <Badge size="sm" variant="success">This browser</Badge>}
                        </p>
                        <p className="truncate text-xs text-content-muted">
                          {s.label && s.device ? `${s.device} · ` : ""}
                          {s.is_current ? "Active now" : `Active ${formatDistanceToNow(new Date(s.last_seen_at), { addSuffix: true })}`}
                        </p>
                      </div>
                      <Button
                        variant="ghost" size="icon" aria-label={`Rename ${nameOf(s)}`}
                        onClick={() => { setRenaming(s.session_id); setLabel(s.label ?? ""); }}
                      >
                        <Pencil />
                      </Button>
                      {!s.is_current && (
                        <Button variant="surface" size="sm" disabled={busy === s.session_id} onClick={() => void signOut(s)}>
                          {busy === s.session_id && <Loader2 className="animate-spin" />} Sign out
                        </Button>
                      )}
                    </>
                  )}
                </li>
              );
            })}
          </ul>
          {data.sessions.length === 0 && (
            <p className="text-sm text-content-muted">Nothing to show yet. Devices appear here the next time they open Influnet.</p>
          )}
        </div>
      )}
    </SectionCard>
  );
}
