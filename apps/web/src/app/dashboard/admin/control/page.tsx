"use client";

/**
 * The control room: one page for the owner. What Claude wants to change, whether
 * everything is up, how busy it is, and every admin who is signed in, with a way
 * to sign them out. Refreshes itself while it is on screen.
 */

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { MonitorCog } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { deviceName } from "@/lib/device-name";
import { useAdminAccess } from "@/lib/hooks/use-admin-tier";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button, ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { StatCard } from "@/components/ui/stat-card";
import { ClaudeRequests } from "@/components/dashboard/admin/claude-requests";
import { visibleAdminGroups } from "@/components/dashboard/admin/console/nav";
import { LiveChecks } from "@/components/dashboard/admin/live-checks";
import { DeveloperGate } from "@/components/dashboard/admin/developer-gate";
import { dateTime } from "@/components/dashboard/admin/kit";

const REFRESH_MS = 30_000;
/** How many of a person's sign-ins show before "Show all". */
const FIRST = 3;
const RANGES = [
  { hours: 1, label: "Last hour" },
  { hours: 24, label: "24 hours" },
  { hours: 168, label: "7 days" },
];
const KINDS: [string, string][] = [
  ["api_ios", "iPhone app"],
  ["api_android", "Android app"],
  ["api_web", "Website data"],
  ["website", "Website pages"],
  ["phone_website", "Website on phones"],
  ["admin", "Admin console"],
  ["claude", "Claude"],
  ["api_other", "Other"],
];
const TIER: Record<string, string> = { owner: "Owner", super: "Super admin", admin: "Admin", staff: "Staff" };

interface Session {
  session_id: string;
  user_id: string;
  name: string | null;
  email: string | null;
  tier: string;
  two_step: boolean;
  user_agent: string | null;
  ip: string | null;
  created_at: string;
  last_seen_at: string;
  minutes_today: number;
  minutes: number;
  requests: number;
  pages: { page: string; minutes: number; requests: number; last_at: string }[];
}
interface Control {
  hours: number;
  current: string | null;
  sessions: Session[];
  server: { up_seconds: number; memory_mb: number };
  traffic: {
    series: { at: string; requests: number; errors: number }[];
    kinds: Record<string, number>;
    since: string | null;
    people: { signed_in: number; last_hour: number; ios: number; android: number; web: number };
    database_bytes: number;
    database_connections: number;
  };
}
interface Health {
  environment: { app_env: string };
  database: { reachable: boolean; latency_ms: number };
  integrations: { name: string; configured: boolean; required: boolean }[];
  features: { migration: string; label: string; applied: boolean }[];
}
interface Vendors { vendors: { key: string; configured: boolean; enabled: boolean; breaker: string }[] }
interface Errors { configured: boolean; ok: boolean; counts: { issues: number; newIssues: number; usersAffected: number } }

const count = (n: number) => n.toLocaleString("en-IN");
const duration = (minutes: number) =>
  minutes < 60 ? `${Math.floor(minutes)} min` : minutes < 2880 ? `${Math.floor(minutes / 60)} h ${Math.floor(minutes % 60)} min` : `${Math.floor(minutes / 1440)} days`;

/** "expo_push" as people say it. */
const plain = (key: string) => key.replaceAll("_", " ").replace(/^./, (c) => c.toUpperCase());

/** Exact enough to see who is here right now. */
function lastSeen(at: string) {
  const minutes = (Date.now() - new Date(at).getTime()) / 60_000;
  return minutes < 2 ? "just now" : `${duration(minutes)} ago`;
}

function Section({ title, note, action, children }: { title: string; note?: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-content">{title}</h2>
          {note && <p className="mt-0.5 text-sm text-content-muted">{note}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

function HealthNow({ data }: { data: Control }) {
  const [health, setHealth] = useState<Health | null>(null);
  const [vendors, setVendors] = useState<Vendors | null>(null);
  const [errors, setErrors] = useState<Errors | null>(null);
  const [failed, setFailed] = useState(false);

  // Read again with every refresh of the page around it.
  useEffect(() => {
    let gone = false;
    void Promise.all([
      apiFetch<Health>("/api/admin/health"),
      apiFetch<Vendors>("/api/admin/vendors"),
      apiFetch<Errors>("/api/admin/errors"),
    ]).then(([h, v, e]) => {
      if (gone) return;
      setFailed(!h.ok || !v.ok);
      if (h.data) setHealth(h.data);
      if (v.data) setVendors(v.data);
      if (e.data) setErrors(e.data);
    });
    return () => {
      gone = true;
    };
  }, [data]);

  const problems = [
    ...(failed ? ["The health check itself did not answer"] : []),
    ...(health && !health.database.reachable ? ["The database does not answer"] : []),
    ...(health?.integrations.filter((i) => i.required && !i.configured).map((i) => `${i.name} is not set up`) ?? []),
    ...(health?.features.filter((f) => !f.applied).map((f) => `Database update ${f.migration} is missing (${f.label})`) ?? []),
    ...(vendors?.vendors.filter((v) => v.configured && v.enabled && v.breaker === "open").map((v) => `${plain(v.key)} is failing, so we stopped calling it for now`) ?? []),
  ];
  // Somebody's choice, not a fault.
  const off = vendors?.vendors.filter((v) => !v.enabled).map((v) => plain(v.key)) ?? [];

  return (
    <Section
      title="Health"
      note={health ? `This is the ${health.environment.app_env} system.` : undefined}
      action={
        <div className="flex gap-2">
          <ButtonLink href="/dashboard/admin/health" size="sm" variant="outline">Health</ButtonLink>
          <ButtonLink href="/dashboard/admin/observability" size="sm" variant="outline">Errors</ButtonLink>
        </div>
      }
    >
      {!health && !failed ? (
        <Skeleton className="h-24 w-full rounded-xl" />
      ) : problems.length === 0 ? (
        <p className="text-sm text-ok">Everything is running.</p>
      ) : (
        <ul className="list-disc space-y-1 pl-5 text-sm text-danger">
          {problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}
      {off.length > 0 && <p className="text-sm text-content-soft">Switched off on purpose: {off.join(", ")}.</p>}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Database answers in" value={health ? `${health.database.latency_ms} ms` : "--"} hint={`${count(Math.round(data.traffic.database_bytes / 1_048_576))} MB, ${data.traffic.database_connections} connections`} />
        <StatCard label="Server running for" value={duration(data.server.up_seconds / 60)} hint="The one that answered" />
        <StatCard label="Server memory" value={`${count(data.server.memory_mb)} MB`} hint="The one that answered" />
        <StatCard label="Open bugs" value={errors?.configured && errors.ok ? count(errors.counts.issues) : "--"} hint={!errors ? undefined : !errors.configured ? "Sentry is not connected here" : errors.ok ? `${count(errors.counts.newIssues)} new` : "Could not read Sentry"} />
      </div>
    </Section>
  );
}

function Traffic({ data, onHours }: { data: Control; onHours: (h: number) => void }) {
  const { series, kinds, since, people } = data.traffic;
  const total = series.reduce((n, s) => n + s.requests, 0);
  const errors = series.reduce((n, s) => n + s.errors, 0);
  const top = Math.max(1, ...series.map((s) => s.requests));
  const label = (at: string) =>
    new Date(at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", ...(data.hours === 168 ? { day: "numeric", month: "short" } : { hour: "numeric", minute: "2-digit" }) });

  return (
    <Section
      title="Requests"
      note={since ? `Counted since ${dateTime(since)}.` : "Counting starts now. The first numbers show in a minute."}
      action={
        <div className="flex gap-2">
          {RANGES.map((r) => (
            <Button key={r.hours} size="sm" variant={data.hours === r.hours ? "brand" : "outline"} aria-pressed={data.hours === r.hours} onClick={() => onHours(r.hours)}>
              {r.label}
            </Button>
          ))}
        </div>
      }
    >
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Requests" value={count(total)} hint={data.hours === 1 ? `${count(Math.round(total / 60))} a minute` : undefined} />
        <StatCard label="Failed on our side" value={count(errors)} />
        <StatCard label="People active, last hour" value={count(people.last_hour)} />
        <StatCard label="App and website logins" value={count(people.signed_in)} hint={`${count(people.ios)} iPhone, ${count(people.android)} Android, ${count(people.web)} web`} />
      </div>
      <Card className="p-5">
        <div className="flex h-36 items-end gap-px" role="img" aria-label={`${count(total)} requests, most at once ${count(top)}`}>
          {series.map((s) => (
            <div key={s.at} className="group flex h-full min-w-0 flex-1 items-end" title={`${label(s.at)}: ${count(s.requests)} requests${s.errors ? `, ${count(s.errors)} failed` : ""}`}>
              <div
                className={cn("w-full rounded-t-sm group-hover:opacity-70", s.errors ? "bg-danger" : "bg-brand")}
                style={{ height: s.requests ? `${Math.max(2, (s.requests / top) * 100)}%` : 0 }}
              />
            </div>
          ))}
        </div>
        <div className="mt-2 flex justify-between text-xs text-content-muted">
          <span>{series[0] ? label(series[0].at) : ""}</span>
          <span>{errors > 0 && "Red: some requests failed"}</span>
          <span>Now</span>
        </div>
        <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-2 border-t border-hairline pt-4 text-sm sm:grid-cols-4">
          {KINDS.filter(([k]) => kinds[k]).map(([k, name]) => (
            <div key={k} className="flex justify-between gap-2">
              <dt className="text-content-muted">{name}</dt>
              <dd className="tabular-nums text-content">{count(kinds[k]!)}</dd>
            </div>
          ))}
        </dl>
      </Card>
    </Section>
  );
}

function Admins({ data, reload }: { data: Control; reload: () => Promise<void> }) {
  const { access } = useAdminAccess();
  const names = useMemo(
    () => new Map(visibleAdminGroups(access).flatMap((g) => g.items.map((i) => [i.href, i.label] as const))),
    [access],
  );
  const [open, setOpen] = useState<string | null>(null);
  /** What a second press will sign out: one sign-in, or "others". */
  const [sure, setSure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  /** People whose every sign-in is listed, not only the newest. */
  const [all, setAll] = useState<string[]>([]);
  const others = data.sessions.filter((s) => s.session_id !== data.current);
  // Newest first already, so a person is placed by their latest sign-in.
  const people = [...new Set(data.sessions.map((s) => s.user_id))].map((id) => {
    const theirs = data.sessions.filter((s) => s.user_id === id);
    return { id, theirs, endable: theirs.filter((s) => s.session_id !== data.current).map((s) => s.session_id) };
  });

  const pageName = (path: string) => {
    if (path === "other") return "Not known";
    const known = [...names.keys()].filter((h) => path === h || path.startsWith(`${h}/`)).sort((a, b) => b.length - a.length)[0];
    return known ? names.get(known)! : path;
  };
  const end = async (key: string, ids: string[]) => {
    if (sure !== key) return setSure(key);
    setBusy(true);
    setError("");
    const res = await apiFetch("/api/admin/control/sessions", { method: "DELETE", body: JSON.stringify({ session_ids: ids }) });
    if (!res.ok) setError(res.error || "Could not sign them out. Please try again.");
    await reload();
    setBusy(false);
    setSure(null);
  };

  return (
    <Section
      title={`Admins signed in (${people.length})`}
      note="Every sign-in that still works, with the pages it opened in the last 30 days."
      action={
        others.length > 0 && (
          <Button size="sm" variant={sure === "others" ? "destructive" : "outline"} disabled={busy} onClick={() => end("others", others.map((s) => s.session_id))}>
            {sure === "others" ? `Yes, sign out ${others.length}` : "Sign out all others"}
          </Button>
        )
      }
    >
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      {people.map(({ id, theirs, endable }) => (
        <Card key={id} className="divide-y divide-hairline p-0">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-3 p-4">
            <div className="min-w-0 flex-1 basis-64">
              <h3 className="flex flex-wrap items-center gap-2 font-semibold text-content">
                {theirs[0].name || theirs[0].email}
                <Badge>{TIER[theirs[0].tier] ?? theirs[0].tier}</Badge>
              </h3>
              <p className="mt-0.5 break-words text-sm text-content-muted">
                {theirs[0].email}. {count(theirs.length)} {theirs.length === 1 ? "sign-in" : "sign-ins"}.
              </p>
            </div>
            {endable.length > 1 && (
              <Button size="sm" variant={sure === id ? "destructive" : "outline"} disabled={busy} onClick={() => end(id, endable)}>
                {sure === id ? `Yes, sign out ${endable.length}` : `Sign out all ${endable.length}`}
              </Button>
            )}
          </div>
          {(all.includes(id) ? theirs : theirs.slice(0, FIRST)).map((s) => {
            const mine = s.session_id === data.current;
            return (
              <div key={s.session_id} className="p-4">
                <div className="flex flex-wrap items-start gap-x-4 gap-y-3">
                  <div className="min-w-0 flex-1 basis-64 text-sm">
                    <p className="flex flex-wrap items-center gap-2 text-content">
                      {deviceName(s.user_agent)}{s.ip ? `, ${s.ip}` : ""}
                      {mine && <Badge variant="success">You, now</Badge>}
                      {!s.two_step && <Badge variant="warning">Password only</Badge>}
                    </p>
                    <p className="mt-0.5 text-content-soft">
                      Signed in {dateTime(s.created_at)}. Last active {lastSeen(s.last_seen_at)}.
                    </p>
                  </div>
                  <div className="text-sm text-content-soft">
                    <p>{duration(s.minutes_today)} today</p>
                    <p>{count(s.requests)} requests</p>
                  </div>
                  <div className="flex gap-2">
                    <Button size="sm" variant="outline" aria-expanded={open === s.session_id} disabled={s.pages.length === 0} onClick={() => setOpen(open === s.session_id ? null : s.session_id)}>
                      {s.pages.length === 0 ? "No pages yet" : `Pages (${s.pages.length})`}
                    </Button>
                    {!mine && (
                      <Button size="sm" variant={sure === s.session_id ? "destructive" : "outline"} disabled={busy} onClick={() => end(s.session_id, [s.session_id])}>
                        {sure === s.session_id ? "Yes, sign out" : "Sign out"}
                      </Button>
                    )}
                  </div>
                </div>
                {open === s.session_id && (
                  <ul className="mt-3 space-y-1.5 border-t border-hairline pt-3 text-sm">
                    {s.pages.map((p) => (
                      <li key={p.page} className="flex flex-wrap justify-between gap-x-4">
                        <span className="text-content">{pageName(p.page)}</span>
                        <span className="text-content-muted">{duration(p.minutes)}, last {lastSeen(p.last_at)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
          {theirs.length > FIRST && !all.includes(id) && (
            <div className="p-4">
              <Button size="sm" variant="ghost" onClick={() => setAll([...all, id])}>Show all {count(theirs.length)}</Button>
            </div>
          )}
        </Card>
      ))}
    </Section>
  );
}

function ControlRoom() {
  const wanted = useSearchParams().get("request");
  const [hours, setHours] = useState(24);
  const [data, setData] = useState<Control | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const res = await apiFetch<Control>(`/api/admin/control?hours=${hours}`, { cache: "no-store" });
    if (!res.ok || !res.data) return setError(res.error || "Could not read what is going on");
    setError("");
    setData(res.data);
  }, [hours]);
  useEffect(() => {
    void load();
    const timer = setInterval(() => document.visibilityState === "visible" && void load(), REFRESH_MS);
    return () => clearInterval(timer);
  }, [load]);

  if (!data) return error ? <p role="alert" className="text-sm text-danger">{error}</p> : <Skeleton className="h-96 w-full rounded-2xl" />;
  return (
    <div className="space-y-8">
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      <Section title="Claude needs your approval" note="Only what Claude asked for. The team's own approvals stay on the Approvals page.">
        <ClaudeRequests wanted={wanted} />
      </Section>
      <HealthNow data={data} />
      <LiveChecks />
      <Traffic data={data} onHours={setHours} />
      <Admins data={data} reload={load} />
    </div>
  );
}

export default function ControlRoomPage() {
  return (
    <DeveloperGate owner>
      <div className="admin-page">
        <PageHeader eyebrow="Owner" title="Control room" subtitle="Everything going on, on one page. Only you can open it." icon={<MonitorCog />} />
        <Suspense>
          <ControlRoom />
        </Suspense>
      </div>
    </DeveloperGate>
  );
}
