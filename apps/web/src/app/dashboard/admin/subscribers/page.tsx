"use client";

/**
 * Pro subscribers and renewal reminders (migration 155).
 *
 * Pro is sold as a fixed 30-day period paid with a one-off order, not a
 * mandate, so EVERY renewal is a deliberate repurchase — which is exactly why
 * the expiring list and its reminders matter to revenue.
 */

import { useEffect, useState } from "react";
import { BellRing, Crown } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { BarChart, CHART_COLORS } from "@/components/ui/chart";
import {
  AdminPage, Badge, Button, DataTable, ExportButton, KpiRow, SectionCard,
  ago, buildQuery, dateOnly, nf, pct, rupees, useInsight,
} from "@/components/dashboard/admin/kit";

const STATE_LABEL: Record<string, string> = {
  active: "Active", expiring: "Expiring soon", grace: "In grace", halted: "Payment failed", expired: "Expired",
};
const STATE_VARIANT: Record<string, any> = {
  active: "success", expiring: "warning", grace: "warning", halted: "danger", expired: "neutral",
};

const PAY_MODE: Record<string, { label: string; hint: string }> = {
  autopay: { label: "Autopay", hint: "Renews by itself" },
  online: { label: "Online, each time", hint: "Pays at checkout every period" },
  offline: { label: "Manual payment", hint: "UPI, cash or bank transfer" },
  granted: { label: "Free, given by us", hint: "No payment" },
};

export default function SubscribersPage() {
  const [state, setState] = useState("");
  const [page, setPage] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [payMode, setPayMode] = useState("");
  const params = { state, pay_mode: payMode, limit: 50, offset: page * 50 };
  const { data, loading, error, reload } = useInsight<any>("subscribers", null, params);
  const [grants, setGrants] = useState<any[]>([]);
  const [grantEmail, setGrantEmail] = useState("");
  const [grantStart, setGrantStart] = useState(() => new Date().toISOString().slice(0, 10));
  const [grantEnd, setGrantEnd] = useState("");
  const [grantNote, setGrantNote] = useState("");
  const [grantMsg, setGrantMsg] = useState("");

  const loadGrants = async () => {
    const r = await apiFetch<{ grants: any[] }>("/api/admin/subscriptions");
    if (r.ok && r.data) setGrants(r.data.grants);
  };
  useEffect(() => { void loadGrants(); }, []);

  // Dates are picked as calendar days in India time: the plan starts at the
  // first moment of the start day and runs to the last moment of the end day.
  const grant = async () => {
    setGrantMsg("");
    if (!grantEmail.trim() || !grantStart || !grantEnd) {
      setGrantMsg("Email, start date and end date are all required.");
      return;
    }
    const r = await apiFetch("/api/admin/subscriptions", {
      method: "POST",
      body: JSON.stringify({
        email: grantEmail.trim(),
        starts_at: `${grantStart}T00:00:00+05:30`,
        ends_at: `${grantEnd}T23:59:59+05:30`,
        note: grantNote.trim() || undefined,
      }),
    });
    setGrantMsg(r.ok ? "Pro granted. The app picks it up on its own." : r.error || "Could not grant.");
    if (r.ok) { setGrantEmail(""); setGrantNote(""); void loadGrants(); reload(); }
  };

  const endGrant = async (userId: string, name: string) => {
    if (!window.confirm(`End ${name}'s manual Pro plan now?`)) return;
    const r = await apiFetch("/api/admin/subscriptions", { method: "DELETE", body: JSON.stringify({ user_id: userId }) });
    setGrantMsg(r.ok ? "Manual plan ended." : r.error || "Could not end it.");
    void loadGrants(); reload();
  };
  const s = data?.summary ?? {};

  const monthly = (data?.monthly ?? []).map((m: any) => ({
    name: m.month,
    New: m.new,
    Renewals: m.renewals,
    Expired: m.expired,
  }));

  const remind = async (row: any) => {
    if (!window.confirm(`Send a renewal reminder to ${row.name}?`)) return;
    setBusy(row.user_id);
    const daysLeft = row.days_left ?? 0;
    const created = await apiFetch<{ broadcast: { id: string } }>("/api/admin/broadcasts", {
      method: "POST",
      body: JSON.stringify({
        name: `Renewal reminder — ${row.name} — ${new Date().toISOString().slice(0, 10)}`,
        kind: "reminder",
        title: daysLeft > 0 ? `Your Pro plan ends in ${daysLeft} days` : "Your Pro plan has ended",
        body: "Renew to keep your Pro limits, badge and insights without a gap.",
        deep_link: "/dashboard/billing",
        cta_label: "Renew Pro",
        channels: ["push", "in_app", "email"],
        audience: { user_ids: [row.user_id] },
      }),
    });
    if (created.ok && created.data) {
      const sent = await apiFetch(`/api/admin/broadcasts/${created.data.broadcast.id}`, {
        method: "PATCH",
        body: JSON.stringify({ action: "send_now" }),
      });
      setNote(sent.ok ? `Reminder sent to ${row.name}.` : sent.error || "Could not send.");
    } else {
      setNote(created.error || "Could not send.");
    }
    setBusy(null);
    reload();
  };

  return (
    <AdminPage
      eyebrow="Influnet dashboard"
      title="Premium subscribers"
      subtitle="Who has Pro, how they pay for it, and whose plan is about to end"
      icon={<Crown />}
      error={error}
      actions={<ExportButton path={`/api/admin/insights/subscribers?${buildQuery(null, { ...params, limit: 500, format: "csv" })}`} filename="influnet-subscribers.csv" />}
    >
      <KpiRow
        loading={loading}
        columns={5}
        items={[
          { label: "Active", value: nf.format(s.active ?? 0), tone: "success" },
          { label: "MRR", value: rupees(s.mrr_paise, { compact: true }), tone: "warning", hint: `${rupees(data?.price_paise)} per month` },
          { label: "Expiring soon", value: nf.format(s.expiring ?? 0), tone: "warning", hint: "Within 7 days" },
          { label: "Churn (30d)", value: pct(s.churn_rate_30d, 1), tone: "neutral", inverse: true, hint: `${s.expired_last_30d ?? 0} lapsed` },
          { label: "Lifetime revenue", value: rupees(s.lifetime_revenue_paise, { compact: true }), tone: "info", hint: `${s.paying_customers_ever ?? 0} customers ever` },
        ]}
      />

      <SubscriptionRequests onApproved={reload} />

      <SectionCard eyebrow="Split" title="How they pay">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {(data?.pay_modes ?? []).map((m: any) => (
            <button
              key={m.mode}
              type="button"
              aria-pressed={payMode === m.mode}
              onClick={() => { setPayMode(payMode === m.mode ? "" : m.mode); setPage(0); }}
              className={`rounded-2xl border border-hairline px-4 py-3 text-left transition-colors ${payMode === m.mode ? "bg-brand-soft" : "bg-surface-muted hover:bg-surface-card"}`}
            >
              <span className="block text-sm font-semibold text-content">{PAY_MODE[m.mode]?.label ?? m.mode}</span>
              <span className="mt-1 block text-2xl font-bold tabular-nums text-content">{nf.format(m.active)}</span>
              <span className="block text-xs text-content-muted">{m.expiring ? `${nf.format(m.expiring)} ending soon` : PAY_MODE[m.mode]?.hint}</span>
            </button>
          ))}
        </div>
      </SectionCard>

      {note && <p className="text-sm font-semibold text-brand-strong">{note}</p>}

      <SectionCard eyebrow="No payment needed" title="Grant Pro manually">
        <div className="grid gap-3 sm:grid-cols-4">
          <input value={grantEmail} onChange={(e) => setGrantEmail(e.target.value)} placeholder="Creator's email" className="h-9 rounded-lg border border-hairline-strong bg-surface-card px-3 text-sm sm:col-span-2" />
          <label className="text-xs font-semibold text-content-soft">Starts
            <input type="date" value={grantStart} onChange={(e) => setGrantStart(e.target.value)} className="mt-1 h-9 w-full rounded-lg border border-hairline-strong bg-surface-card px-2 text-sm" />
          </label>
          <label className="text-xs font-semibold text-content-soft">Ends
            <input type="date" value={grantEnd} onChange={(e) => setGrantEnd(e.target.value)} className="mt-1 h-9 w-full rounded-lg border border-hairline-strong bg-surface-card px-2 text-sm" />
          </label>
          <input value={grantNote} onChange={(e) => setGrantNote(e.target.value)} placeholder="Note (why — optional)" className="h-9 rounded-lg border border-hairline-strong bg-surface-card px-3 text-sm sm:col-span-3" />
          <Button onClick={grant}>Grant Pro</Button>
        </div>
        {grantMsg && <p className="mt-3 text-sm font-semibold text-brand-strong">{grantMsg}</p>}
        {grants.length > 0 && (
          <ul className="mt-4 divide-y divide-hairline text-sm">
            {grants.map((g) => (
              <li key={g.user_id} className="flex items-center justify-between gap-3 py-2">
                <div className="min-w-0">
                  <p className="truncate font-semibold text-content">{g.name ?? g.email}</p>
                  <p className="truncate text-xs text-content-muted">
                    {dateOnly(g.starts_at)} → {dateOnly(g.current_period_end)}{g.grant_note ? ` · ${g.grant_note}` : ""}
                  </p>
                </div>
                <Button variant="secondary" onClick={() => endGrant(g.user_id, g.name ?? g.email)}>End now</Button>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>

      <SectionCard eyebrow="History" title="New vs renewals per month">
        {monthly.length === 0 ? (
          <p className="py-12 text-center text-sm text-content-muted">No subscription history yet.</p>
        ) : (
          <BarChart
            data={monthly}
            config={{
              New: { label: "New", color: CHART_COLORS[0] },
              Renewals: { label: "Renewals", color: CHART_COLORS[2] },
              Expired: { label: "Lapsed", color: CHART_COLORS[6] },
            }}
            bars={[{ dataKey: "New", color: CHART_COLORS[0] }, { dataKey: "Renewals", color: CHART_COLORS[2] }, { dataKey: "Expired", color: CHART_COLORS[6] }]}
            height={240}
          />
        )}
      </SectionCard>

      <SectionCard
        eyebrow={`${nf.format(data?.total ?? 0)} subscribers`}
        title="Subscribers & renewals"
        bodyClassName="px-0 sm:px-0"
        action={
          <select value={state} onChange={(e) => { setState(e.target.value); setPage(0); }} className="h-8 rounded-lg border border-hairline-strong bg-surface-card py-0 pl-2.5 pr-7 text-xs font-semibold text-content-soft">
            <option value="">Everyone</option>
            <option value="active">Active</option>
            <option value="expiring">Expiring soon</option>
            <option value="grace">In grace</option>
            <option value="halted">Payment failed</option>
            <option value="expired">Expired</option>
          </select>
        }
      >
        <DataTable
          loading={loading}
          rows={data?.rows ?? []}
          total={data?.total}
          page={page}
          onPage={setPage}
          columns={[
            { key: "name", label: "Subscriber", render: (r: any) => (
              <div className="min-w-0">
                <p className="truncate font-semibold text-content">{r.name}</p>
                <p className="truncate text-xs text-content-muted">{r.email}</p>
              </div>
            ) },
            { key: "state", label: "State", render: (r: any) => <Badge size="sm" variant={STATE_VARIANT[r.state] ?? "neutral"}>{STATE_LABEL[r.state] ?? r.state}</Badge> },
            { key: "pay_mode", label: "Pays by", render: (r: any) =>
              r.pay_mode === "autopay" && r.provider === "google_play"
                ? "Autopay · Google Play"
                : r.pay_mode === "autopay" && r.provider !== "google_play"
                  ? "Autopay · Razorpay"
                  : PAY_MODE[r.pay_mode]?.label ?? "—" },
            { key: "current_period_end", label: "Period ends", render: (r: any) => (
              <div className="min-w-0">
                <p className="text-sm text-content">{dateOnly(r.current_period_end)}</p>
                {r.days_left != null && (
                  <p className="text-xs text-content-muted">{r.days_left >= 0 ? `${r.days_left} days left` : `${Math.abs(r.days_left)} days ago`}</p>
                )}
              </div>
            ) },
            { key: "payments", label: "Payments", align: "right" },
            { key: "paid_paise", label: "Paid", align: "right", render: (r: any) => rupees(r.paid_paise) },
            { key: "last_active_at", label: "Last active", align: "right", render: (r: any) => ago(r.last_active_at) },
            { key: "remind", label: "", align: "right", render: (r: any) => (
              <Button
                variant="surface"
                size="sm"
                disabled={busy === r.user_id}
                onClick={(e) => { e.stopPropagation(); void remind(r); }}
                title={r.last_reminded_at ? `Last reminded ${ago(r.last_reminded_at)}` : "Never reminded"}
              >
                <BellRing /> {busy === r.user_id ? "Sending…" : "Remind"}
              </Button>
            ) },
          ]}
        />
        <p className="px-5 pt-3 text-xs text-content-muted">
          Automatic reminders go out 7, 3 and 1 days before a plan ends, and once just after — from the daily
          maintenance job. This button sends one immediately.
        </p>
      </SectionCard>
    </AdminPage>
  );
}

interface SubRequest {
  id: string;
  user_id: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  months: number;
  note: string | null;
  status: "pending" | "contacted" | "approved" | "declined" | "cancelled";
  created_at: string;
  is_test_user: boolean;
}

/**
 * Manual subscription requests (migration 212). A creator asks from the app;
 * the team calls them, takes the money, and approves here, which gives Pro
 * for the months they asked for.
 */
function SubscriptionRequests({ onApproved }: { onApproved: () => void }) {
  const [rows, setRows] = useState<SubRequest[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState("");

  async function load() {
    const r = await apiFetch<{ requests: SubRequest[] }>("/api/admin/subscriptions/requests?status=open");
    if (r.ok && r.data) setRows(r.data.requests);
    else setErr(r.error || "Could not load requests");
  }
  useEffect(() => {
    void load();
  }, []);

  async function act(req: SubRequest, action: "contacted" | "approve" | "decline") {
    if (action === "approve" && !window.confirm(`Give ${req.name || req.email} Pro for ${req.months} month${req.months === 1 ? "" : "s"}, starting today? Only do this once they have paid.`)) return;
    if (action === "decline" && !window.confirm(`Decline ${req.name || req.email}'s request?`)) return;
    setBusy(req.id);
    const r = await apiFetch("/api/admin/subscriptions/requests", {
      method: "PATCH",
      body: JSON.stringify({ id: req.id, action }),
    });
    setBusy(null);
    if (!r.ok) {
      setErr(r.error || "Could not update the request");
      return;
    }
    setErr("");
    await load();
    if (action === "approve") onApproved();
  }

  return (
    <SectionCard eyebrow="Manual payment" title={`Subscription requests${rows ? ` (${rows.length})` : ""}`}>
      {err && <p className="mb-2 text-sm font-semibold text-danger">{err}</p>}
      {rows === null ? (
        <p className="text-sm text-content-muted">Loading…</p>
      ) : rows.length === 0 ? (
        <p className="text-sm text-content-muted">No open requests. Creators ask from the Plan screen in the app or on the website.</p>
      ) : (
        <ul className="divide-y divide-hairline">
          {rows.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="min-w-0">
                <a href={`/dashboard/admin/users/${r.user_id}`} className="text-sm font-semibold text-content hover:underline">
                  {r.name || r.email || "Unnamed"}
                </a>
                {r.is_test_user && <span className="ml-2 rounded bg-warning-soft px-1.5 py-0.5 text-xs font-semibold text-warning">Test</span>}
                <div className="text-xs text-content-muted">
                  {r.phone || r.email || "—"} · {r.months} month{r.months === 1 ? "" : "s"} · asked{" "}
                  {new Date(r.created_at).toLocaleDateString()}
                  {r.status === "contacted" && " · contacted"}
                </div>
                {r.note && <div className="mt-1 text-xs text-content-soft">&ldquo;{r.note}&rdquo;</div>}
              </div>
              <div className="flex gap-2">
                {r.status === "pending" && (
                  <button type="button" disabled={busy === r.id} onClick={() => act(r, "contacted")} className="h-8 rounded-lg border border-hairline-strong px-3 text-xs font-semibold text-content-soft hover:text-content disabled:opacity-50">
                    Mark contacted
                  </button>
                )}
                <button type="button" disabled={busy === r.id} onClick={() => act(r, "approve")} className="h-8 rounded-lg bg-brand px-3 text-xs font-semibold text-white disabled:opacity-50">
                  Paid · give Pro
                </button>
                <button type="button" disabled={busy === r.id} onClick={() => act(r, "decline")} className="h-8 rounded-lg px-3 text-xs font-semibold text-content-muted hover:text-danger disabled:opacity-50">
                  Decline
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </SectionCard>
  );
}
