"use client";

/**
 * Login access: how many phones and browsers an account may use at once, and
 * special limits for one account. Given here by a super admin; the account's
 * owner manages the devices themselves in Settings.
 */
import { Linked } from "@/components/dashboard/admin/linked";
import { useState } from "react";
import { KeyRound } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { useAdminAccess } from "@/lib/hooks/use-admin-tier";
import {
  AdminPage, Badge, Button, DataTable, Input, KpiRow, SectionCard, ago, dateOnly, istToday, nf, useInsight,
} from "@/components/dashboard/admin/kit";
import { Labeled, SearchBox, Select } from "@/components/dashboard/admin/form";

const FILTERS = { granted: "Special limits", over: "Over the limit" };
const SOURCE: Record<string, string> = { granted: "Special", pro: "Pro", standard: "Standard" };

export default function AccessPage() {
  const { access } = useAdminAccess();
  const isSuper = access?.tier === "super";
  const [filter, setFilter] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState<string | null>(null);
  const [msg, setMsg] = useState("");
  const { data, loading, error, reload } = useInsight<any>("access", null, { filter, search: query, limit: 50, offset: page * 50 });
  const s = data?.summary ?? {};
  const settings = data?.settings;
  const selected = (data?.rows ?? []).find((r: any) => r.user_id === open);

  const call = async (method: string, body: unknown, done: string) => {
    setMsg("");
    const res = await apiFetch("/api/admin/access", { method, body: JSON.stringify(body) });
    setMsg(res.ok ? done : res.error || "Could not save that.");
    if (res.ok) reload();
    return res.ok;
  };

  const toggle = () => {
    const on = !settings.enforced;
    if (!window.confirm(on
      ? `Turn the login limit on? ${nf.format(s.over_limit ?? 0)} accounts are over it now and will be signed out of their oldest devices the next time they are used.`
      : "Turn the login limit off? Accounts will be able to stay signed in on any number of devices.")) return;
    void call("PATCH", { enforced: on }, on ? "The limit is on." : "The limit is off.");
  };

  return (
    <AdminPage
      eyebrow="People & support"
      title="Login access"
      subtitle="How many phones and browsers each account can use at the same time"
      icon={<KeyRound />}
      error={error}
      actions={<Button variant="surface" size="lg" onClick={reload}>Refresh</Button>}
    >
      <KpiRow
        loading={loading}
        columns={5}
        items={[
          { label: "Accounts signed in", value: nf.format(s.accounts_signed_in ?? 0) },
          { label: "Phones", value: nf.format(s.phones ?? 0), tone: "info" },
          { label: "Browsers", value: nf.format(s.browsers ?? 0), tone: "info" },
          { label: "Over the limit", value: nf.format(s.over_limit ?? 0), tone: s.over_limit > 0 ? "warning" : "success" },
          { label: "Signed out (7 days)", value: nf.format(s.signed_out_7d ?? 0), tone: "neutral", hint: "By a newer login" },
        ]}
      />

      {settings && (
        <SectionCard
          eyebrow="For everyone"
          title={settings.enforced ? "The login limit is on" : "The login limit is off"}
          action={isSuper && <Button variant={settings.enforced ? "surface" : "brand"} size="lg" onClick={toggle}>{settings.enforced ? "Turn off" : "Turn on"}</Button>}
        >
          <p className="mb-4 text-sm text-content-soft">
            {settings.enforced
              ? "Signing in on one device too many signs out the oldest one of the same kind."
              : "Devices are being listed, but nobody is signed out. Turn this on when customers have been told."}
          </p>
          <StandardLimits key={JSON.stringify(settings)} settings={settings} readOnly={!isSuper} onSave={(v) => call("PATCH", v, "Limits saved.")} />
        </SectionCard>
      )}
      {msg && <p role="status" className="text-sm font-semibold text-content">{msg}</p>}

      {selected && (
        <AccountPanel
          key={`${selected.user_id}:${selected.mobile_limit}:${selected.web_limit}:${selected.granted}`}
          row={selected}
          canGive={isSuper}
          onClose={() => setOpen(null)}
          onGive={(v) => call("POST", { user_id: selected.user_id, ...v }, "Access saved.")}
          onTakeBack={() => call("DELETE", { user_id: selected.user_id }, "Back to the standard limits.")}
          onEnd={(id) => call("DELETE", { session_id: id }, "Device signed out.")}
        />
      )}

      <SectionCard
        eyebrow={`${nf.format(data?.total ?? 0)} accounts`}
        title="Accounts"
        bodyClassName="px-0 sm:px-0"
        action={
          <div className="flex flex-wrap items-center gap-2">
            <SearchBox placeholder="Name or email…" onSearch={(q) => { setPage(0); setQuery(q); }} />
            <Select compact all="Everyone" aria-label="Show" value={filter} options={FILTERS} onChange={(v) => { setFilter(v); setPage(0); }} />
          </div>
        }
      >
        <DataTable
          loading={loading}
          rows={data?.rows ?? []}
          total={data?.total}
          page={page}
          onPage={setPage}
          onRowClick={(r: any) => setOpen(r.user_id)}
          columns={[
            { key: "name", label: "Account", render: (r: any) => (
              <div className="min-w-0">
                <p className="truncate font-semibold text-content">{r.name || "—"}</p>
                <p className="truncate text-xs text-content-muted"><Linked field="email" value={r.email} /></p>
              </div>
            ) },
            { key: "role", label: "Type", render: (r: any) => (r.role === "influencer" ? "Creator" : "Brand") },
            { key: "mobile_used", label: "Phones", render: (r: any) => `${r.mobile_used} of ${r.mobile_limit}` },
            { key: "web_used", label: "Browsers", render: (r: any) => `${r.web_used} of ${r.web_limit}` },
            { key: "source", label: "Limits", render: (r: any) => (
              <div className="flex items-center gap-1.5">
                <Badge size="sm" variant={r.source === "granted" ? "brand" : r.source === "pro" ? "warning" : "neutral"}>{SOURCE[r.source] ?? r.source}</Badge>
                {r.over_limit && <Badge size="sm" variant="danger">Over</Badge>}
              </div>
            ) },
            { key: "last_seen_at", label: "Last seen", align: "right", render: (r: any) => ago(r.last_seen_at) },
            { key: "act", label: "", align: "right", render: (r: any) => (
              <Button variant="surface" size="sm" onClick={(e) => { e.stopPropagation(); setOpen(r.user_id); }}>Manage</Button>
            ) },
          ]}
        />
      </SectionCard>
    </AdminPage>
  );
}

const limitOf = (v: string) => (/^\d+$/.test(v) && Number(v) >= 1 && Number(v) <= 50 ? Number(v) : null);

function StandardLimits({ settings, readOnly, onSave }: { settings: any; readOnly: boolean; onSave: (v: any) => Promise<boolean> }) {
  const KEYS = { free_mobile: "Phones, Free and brands", free_web: "Browsers, Free and brands", pro_mobile: "Phones, Pro", pro_web: "Browsers, Pro" };
  const [f, setF] = useState<Record<string, string>>(() => Object.fromEntries(Object.keys(KEYS).map((k) => [k, String(settings[k])])));
  const [err, setErr] = useState("");
  const changed = Object.keys(KEYS).some((k) => f[k] !== String(settings[k]));
  return (
    <form
      className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-5"
      onSubmit={(e) => {
        e.preventDefault();
        const values = Object.fromEntries(Object.keys(KEYS).map((k) => [k, limitOf(f[k])]));
        if (Object.values(values).includes(null)) return setErr("Each limit is a number from 1 to 50.");
        setErr("");
        void onSave(values);
      }}
    >
      {Object.entries(KEYS).map(([k, label]) => (
        <Labeled key={k} label={label}><Input inputMode="numeric" disabled={readOnly} value={f[k]} onChange={(e) => setF((p) => ({ ...p, [k]: e.target.value }))} /></Labeled>
      ))}
      {!readOnly && <Button type="submit" variant="surface" size="lg" disabled={!changed}>Save limits</Button>}
      {err && <p role="alert" className="text-sm font-semibold text-danger sm:col-span-2 lg:col-span-5">{err}</p>}
      {readOnly && <p className="text-xs text-content-muted lg:col-span-5">Only a super admin can change these.</p>}
    </form>
  );
}

function AccountPanel({ row, canGive, onClose, onGive, onTakeBack, onEnd }: {
  row: any;
  canGive: boolean;
  onClose: () => void;
  onGive: (v: any) => Promise<boolean>;
  onTakeBack: () => Promise<boolean>;
  onEnd: (sessionId: string) => Promise<boolean>;
}) {
  const [mobile, setMobile] = useState(String(row.mobile_limit));
  const [web, setWeb] = useState(String(row.web_limit));
  const [until, setUntil] = useState(row.granted && row.expires_at ? String(row.expires_at).slice(0, 10) : "");
  const [note, setNote] = useState(row.note ?? "");
  const [err, setErr] = useState("");
  return (
    <SectionCard eyebrow={row.email ?? "Account"} title={row.name || "Account"} action={<Button variant="surface" size="sm" onClick={onClose}>Close</Button>}>
      <div className="grid gap-6 lg:grid-cols-2">
        <div>
          <p className="mb-2 text-xs font-semibold text-content-soft">Signed in on</p>
          {(row.sessions ?? []).length === 0 ? (
            <p className="text-sm text-content-muted">No device seen yet.</p>
          ) : (
            <ul className="divide-y divide-hairline">
              {row.sessions.map((d: any) => (
                <li key={d.session_id} className="flex items-center justify-between gap-3 py-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-content">{d.label || d.device_name || d.platform}</p>
                    <p className="text-xs text-content-muted">Seen {ago(d.last_seen_at)}</p>
                  </div>
                  <Button variant="surface" size="sm" onClick={() => { if (window.confirm(`Sign ${row.name || "this account"} out of this device?`)) void onEnd(d.session_id); }}>Sign out</Button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <form
          className="grid content-start gap-3 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            const m = limitOf(mobile), w = limitOf(web);
            if (!m || !w) return setErr("Each limit is a number from 1 to 50.");
            setErr("");
            void onGive({ mobile_limit: m, web_limit: w, note: note.trim() || undefined, expires_at: until ? `${until}T23:59:59+05:30` : null });
          }}
        >
          <Labeled label="Phones"><Input inputMode="numeric" disabled={!canGive} value={mobile} onChange={(e) => setMobile(e.target.value)} /></Labeled>
          <Labeled label="Browsers"><Input inputMode="numeric" disabled={!canGive} value={web} onChange={(e) => setWeb(e.target.value)} /></Labeled>
          <Labeled label="Until (empty for no end)"><Input type="date" min={istToday()} disabled={!canGive} value={until} onChange={(e) => setUntil(e.target.value)} /></Labeled>
          <Labeled label="Why (optional)"><Input maxLength={500} disabled={!canGive} value={note} onChange={(e) => setNote(e.target.value)} /></Labeled>
          {err && <p role="alert" className="text-sm font-semibold text-danger sm:col-span-2">{err}</p>}
          {canGive ? (
            <div className="flex flex-wrap gap-2 sm:col-span-2">
              <Button type="submit" variant="brand" size="lg">Give this access</Button>
              {row.granted && <Button type="button" variant="surface" size="lg" onClick={() => { if (window.confirm("Put this account back on the standard limits?")) void onTakeBack(); }}>Back to standard</Button>}
            </div>
          ) : (
            <p className="text-xs text-content-muted sm:col-span-2">Only a super admin can give access.</p>
          )}
          {row.granted && row.expires_at && <p className="text-xs text-content-muted sm:col-span-2">Special limits end {dateOnly(row.expires_at)}.</p>}
        </form>
      </div>
    </SectionCard>
  );
}
