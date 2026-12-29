"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Search } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { SectionCard } from "@/components/ui/section-card";
import { Skeleton } from "@/components/ui/skeleton";
import { StatCard } from "@/components/ui/stat-card";
import { Table, TBody, THead, TRow } from "@/components/ui/table";
import { SegmentedTabs } from "@/components/ui/tabs";

/** What email was sent, held back and bounced, and the limits that govern it. */

interface Settings {
  fallbackDelayMinutes: number;
  userDailyCap: number;
  userMonthlyCap: number;
  globalDailyCap: number;
}

interface Stats {
  totals: {
    sent: number;
    delivered: number;
    bounced: number;
    complained: number;
    failed: number;
    skipped: number;
    recipients: number;
  };
  sent_last_24h: number;
  queued: number;
  daily: { day: string; sent: number; problems: number; skipped: number }[];
  templates: {
    template: string;
    category: string;
    sent: number;
    delivered: number;
    bounced: number;
    failed: number;
    skipped: number;
  }[];
  skip_reasons: { reason: string; count: number }[];
  top_recipients: { user_id: string | null; name: string | null; email: string; sent: number; skipped: number }[];
  suppressed: { email: string; reason: string; detail: string | null; created_at: string }[];
  suppressed_total: number;
  settings: Settings;
  webhookConfigured: boolean;
  enabled: boolean;
}

interface SearchResult {
  people: { email: string; name: string | null; all_time: number; last_30d: number; last_24h: number; skipped: number }[];
  emails: {
    id: string;
    to_email: string;
    template: string;
    status: string;
    subject: string | null;
    error: string | null;
    created_at: string;
  }[];
}

const REASONS: Record<string, string> = {
  seen_in_app: "Already seen in the app",
  bundled: "Merged into one mail",
  daily_cap: "Daily limit per person",
  monthly_cap: "Monthly limit per person",
  global_cap: "Daily limit for everyone",
  opted_out: "Turned off by the person",
  suppressed: "Address bounced or complained",
  unverified: "Address not confirmed",
  template_disabled: "Template switched off",
};

const LIMITS: { key: keyof Settings; label: string; hint: string }[] = [
  { key: "fallbackDelayMinutes", label: "Wait before emailing (minutes)", hint: "Activity mail is dropped if seen in this time. 0 sends at once." },
  { key: "userDailyCap", label: "Per person, per day", hint: "Sign-in, welcome and payment mail is never limited." },
  { key: "userMonthlyCap", label: "Per person, per 30 days", hint: "Same rule." },
  { key: "globalDailyCap", label: "Everyone, per day", hint: "Set below your Resend daily allowance." },
];

const statusVariant = (s: string) =>
  s === "sent" || s === "delivered" ? "success" : s === "skipped" ? "neutral" : s === "pending" ? "warning" : "danger";

export function EmailActivity() {
  const [days, setDays] = useState("30");
  const [stats, setStats] = useState<Stats | null>(null);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState("");
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<SearchResult | null>(null);

  const load = useCallback(async () => {
    const res = await apiFetch<Stats>(`/api/admin/emails?view=stats&days=${days}`);
    if (!res.ok || !res.data) {
      setError(res.error || "Could not load email activity");
      return;
    }
    setError("");
    setStats(res.data);
    setDraft(Object.fromEntries(Object.entries(res.data.settings).map(([k, v]) => [k, String(v)])));
  }, [days]);

  useEffect(() => {
    void load();
  }, [load]);

  async function save() {
    setSaved("");
    const res = await apiFetch("/api/admin/emails", {
      method: "POST",
      body: JSON.stringify({
        action: "settings",
        settings: Object.fromEntries(Object.entries(draft).map(([k, v]) => [k, v.trim() === "" ? NaN : Number(v)])),
      }),
    });
    setSaved(res.ok ? "Saved" : res.error || "Could not save");
    if (res.ok) void load();
  }

  async function search(q: string) {
    setQuery(q);
    if (q.trim().length < 2) return setResult(null);
    const res = await apiFetch<SearchResult>(`/api/admin/emails?view=search&q=${encodeURIComponent(q.trim())}`);
    setResult(res.ok && res.data ? res.data : null);
  }

  if (error) {
    return (
      <div className="flex items-center gap-3 rounded-2xl border border-warning/25 bg-warning-soft px-5 py-4 text-sm font-semibold text-warning">
        <AlertTriangle className="size-5 shrink-0" />
        {error}
      </div>
    );
  }
  if (!stats) return <Skeleton className="h-96 w-full" />;

  const t = stats.totals;
  const peak = Math.max(1, ...stats.daily.map((d) => d.sent));
  const pct = (n: number) => (t.sent ? `${((n / t.sent) * 100).toFixed(1)}% of sent` : undefined);

  return (
    <div className="flex flex-col gap-5">
      <SegmentedTabs
        value={days}
        onValueChange={setDays}
        size="sm"
        className="self-start"
        tabs={[
          { value: "1", label: "Today" },
          { value: "7", label: "7 days" },
          { value: "30", label: "30 days" },
          { value: "90", label: "90 days" },
        ]}
      />

      {(!stats.webhookConfigured || !stats.enabled) && (
        <div className="rounded-2xl border border-warning/25 bg-warning-soft px-5 py-3 text-sm text-warning">
          {!stats.enabled
            ? "Sending is switched off in this environment."
            : "The Resend webhook is not set up here, so delivered, bounced and complained counts stay at zero."}
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Sent" value={t.sent} hint={`${stats.sent_last_24h} in the last 24 hours`} />
        <StatCard label="Delivered" value={t.delivered} hint={pct(t.delivered)} />
        <StatCard label="Bounced" value={t.bounced} hint={pct(t.bounced)} />
        <StatCard label="Marked as spam" value={t.complained} hint={pct(t.complained)} />
        <StatCard label="Not sent (saved)" value={t.skipped} hint="Seen, merged, limited or off" />
        <StatCard label="Failed" value={t.failed} />
        <StatCard label="People emailed" value={t.recipients} />
        <StatCard label="Waiting to be seen" value={stats.queued} hint="Emailed later if unseen" />
      </div>

      <SectionCard eyebrow="Each day (India time)" title="Sent per day">
        <div className="flex h-40 items-end gap-px">
          {stats.daily.map((d) => (
            <div
              key={d.day}
              className="flex h-full flex-1 flex-col justify-end"
              title={`${d.day}: ${d.sent} sent, ${d.skipped} not sent, ${d.problems} bounced or failed`}
            >
              <div
                className={`rounded-t ${d.problems ? "bg-danger" : "bg-brand"}`}
                style={{ height: `${(d.sent / peak) * 100}%`, minHeight: d.sent ? 3 : 0 }}
              />
            </div>
          ))}
        </div>
        <p className="mt-2 text-xs text-content-muted">
          Highest day: {Math.max(0, ...stats.daily.map((d) => d.sent))}. A red bar had a bounce or failure.
        </p>
      </SectionCard>

      <SectionCard eyebrow="What the mail was for" title="By template">
        <Table>
          <THead>
            <TRow>
              <th>Template</th>
              <th>Sent</th>
              <th>Delivered</th>
              <th>Bounced</th>
              <th>Failed</th>
              <th>Not sent</th>
            </TRow>
          </THead>
          <TBody>
            {stats.templates.map((r) => (
              <TRow key={`${r.template}-${r.category}`}>
                <td>
                  {r.template.replace(/_/g, " ")} <span className="text-xs text-content-muted">{r.category}</span>
                </td>
                <td className="tabular-nums">{r.sent}</td>
                <td className="tabular-nums">{r.delivered}</td>
                <td className="tabular-nums">{r.bounced}</td>
                <td className="tabular-nums">{r.failed}</td>
                <td className="tabular-nums">{r.skipped}</td>
              </TRow>
            ))}
          </TBody>
        </Table>
      </SectionCard>

      <div className="grid gap-5 lg:grid-cols-2">
        <SectionCard eyebrow="Who got the most" title="Top 15 people">
          <Table>
            <THead>
              <TRow>
                <th>Person</th>
                <th>Sent</th>
                <th>Not sent</th>
              </TRow>
            </THead>
            <TBody>
              {stats.top_recipients.map((r) => (
                <TRow key={r.email} interactive onClick={() => void search(r.email)}>
                  <td className="max-w-[240px] truncate">
                    {r.name || r.email}
                    {r.name && <span className="block truncate text-xs text-content-muted">{r.email}</span>}
                  </td>
                  <td className="tabular-nums">{r.sent}</td>
                  <td className="tabular-nums">{r.skipped}</td>
                </TRow>
              ))}
            </TBody>
          </Table>
        </SectionCard>

        <SectionCard eyebrow="Why mail was not sent" title="Held back">
          {stats.skip_reasons.length === 0 ? (
            <p className="text-sm text-content-muted">Nothing held back in this period.</p>
          ) : (
            <Table>
              <TBody>
                {stats.skip_reasons.map((r) => (
                  <TRow key={r.reason}>
                    <td>{REASONS[r.reason] ?? r.reason}</td>
                    <td className="text-right tabular-nums">{r.count}</td>
                  </TRow>
                ))}
              </TBody>
            </Table>
          )}
          {stats.suppressed_total > 0 && (
            <div className="mt-4 border-t border-hairline pt-3">
              <p className="mb-2 text-sm font-semibold text-content">
                {stats.suppressed_total} blocked addresses (never mailed again)
              </p>
              <ul className="max-h-48 overflow-y-auto text-xs text-content-soft">
                {stats.suppressed.map((s) => (
                  <li key={s.email} className="truncate py-0.5">
                    {s.email} · {s.reason}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </SectionCard>
      </div>

      <SectionCard eyebrow="One person" title="Every email someone got">
        <div className="relative max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-content-muted" />
          <Input
            className="pl-9"
            placeholder="Name or email address"
            value={query}
            onChange={(e) => void search(e.target.value)}
          />
        </div>
        {result && (
          <div className="mt-4 flex flex-col gap-4">
            {result.people.length === 0 && <p className="text-sm text-content-muted">No email on record for that.</p>}
            {result.people.map((p) => (
              <p key={p.email} className="text-sm">
                <button type="button" className="font-semibold text-content underline" onClick={() => void search(p.email)}>
                  {p.name || p.email}
                </button>{" "}
                <span className="text-content-soft">
                  {p.email} · {p.last_24h} today · {p.last_30d} in 30 days · {p.all_time} ever · {p.skipped} not sent
                </span>
              </p>
            ))}
            {result.emails.length > 0 && (
              <Table>
                <THead>
                  <TRow>
                    <th>When</th>
                    <th>To</th>
                    <th>What</th>
                    <th>Status</th>
                  </TRow>
                </THead>
                <TBody>
                  {result.emails.map((e) => (
                    <TRow key={e.id}>
                      <td className="whitespace-nowrap text-content-muted">{new Date(e.created_at).toLocaleString()}</td>
                      <td className="max-w-[200px] truncate">{e.to_email}</td>
                      <td>
                        {e.subject || e.template.replace(/_/g, " ")}
                        {e.subject && <span className="block text-xs text-content-muted">{e.template.replace(/_/g, " ")}</span>}
                      </td>
                      <td>
                        <Badge variant={statusVariant(e.status)}>{e.status}</Badge>
                        {e.error && <span className="ml-2 text-xs text-content-muted">{REASONS[e.error] ?? e.error}</span>}
                      </td>
                    </TRow>
                  ))}
                </TBody>
              </Table>
            )}
          </div>
        )}
      </SectionCard>

      <SectionCard eyebrow="Limits" title="How much email may go out">
        <div className="grid gap-4 sm:grid-cols-2">
          {LIMITS.map((l) => (
            <div key={l.key}>
              <Label htmlFor={l.key}>{l.label}</Label>
              <Input
                id={l.key}
                type="number"
                min={0}
                value={draft[l.key] ?? ""}
                onChange={(e) => setDraft((d) => ({ ...d, [l.key]: e.target.value }))}
              />
              <p className="mt-1 text-xs text-content-muted">{l.hint}</p>
            </div>
          ))}
        </div>
        <div className="mt-4 flex items-center gap-3">
          <Button onClick={() => void save()}>Save limits</Button>
          {saved && <span className="text-sm text-content-soft">{saved}</span>}
        </div>
      </SectionCard>
    </div>
  );
}
