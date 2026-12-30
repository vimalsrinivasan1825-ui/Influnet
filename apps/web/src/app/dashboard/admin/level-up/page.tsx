"use client";

/**
 * Level Up: the switch that turns the game on, who stands where, and every star
 * with its reason. A star that was cheated can be taken back here.
 */
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Trophy } from "lucide-react";
import { badgeInfo, earnedDay, LEVELS, levelByNumber, levelCount, starReason } from "@influnet/core";
import { apiFetch } from "@/lib/api-client";
import { useAdminAccess } from "@/lib/hooks/use-admin-tier";
import {
  AdminPage, Badge, Button, DataTable, Input, KpiRow, SectionCard, ago, nf, useInsight,
} from "@/components/dashboard/admin/kit";
import { SearchBox, Select } from "@/components/dashboard/admin/form";
import { PageDesignsSwitch } from "./page-designs-switch";

const FILTERS = { million: "1M+ on Instagram", removed: "Had a star removed" };

export default function LevelUpPage() {
  const { access } = useAdminAccess();
  const isSuper = access?.tier === "super";
  const canManage = isSuper || access?.permissions?.level_up === "manage";
  const [filter, setFilter] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState<any | null>(null);
  const [msg, setMsg] = useState("");
  const { data, loading, error, reload } = useInsight<any>("level_up", null, { filter, search: query, limit: 50, offset: page * 50 });
  const s = data?.summary ?? {};
  const on = Boolean(data?.settings?.enabled);
  const most = Math.max(1, ...(data?.levels ?? []).map((l: any) => l.creators));

  const toggle = async () => {
    if (!window.confirm(on
      ? "Turn Level Up off? Levels, stars and badges disappear from the app and from every profile. Nothing is deleted, and turning it on again brings it all back."
      : "Turn Level Up on? Every creator sees their level, stars and badges, and brands see them on profiles and beside applicants.")) return;
    setMsg("");
    const res = await apiFetch("/api/admin/level-up", { method: "PATCH", body: JSON.stringify({ enabled: !on }) });
    setMsg(res.ok ? (on ? "Level Up is off." : "Level Up is on.") : res.error || "Could not change the switch.");
    if (res.ok) reload();
  };

  return (
    <AdminPage
      eyebrow="Engagement"
      title="Level Up"
      subtitle="Creator levels, stars and badges"
      icon={<Trophy />}
      error={error}
      actions={<Button variant="surface" size="lg" onClick={reload}>Refresh</Button>}
    >
      {data?.settings && (
        <SectionCard
          eyebrow="The switch"
          title={on ? "Level Up is on" : "Level Up is off"}
          action={isSuper && <Button variant={on ? "surface" : "brand"} size="lg" onClick={toggle}>{on ? "Turn off" : "Turn on"}</Button>}
        >
          <p className="text-sm text-content-soft">
            {on
              ? "Creators see their level, stars and badges. Brands see the level, badges, rating and usual reply time."
              : "Nobody outside this console sees any of it, and no stars are being given."}
            {data.settings.started_at && ` First turned on ${ago(data.settings.started_at)}. Replies from before then earn nothing.`}
            {!isSuper && " Only a super admin can change this."}
          </p>
        </SectionCard>
      )}
      {msg && <p role="status" className="text-sm font-semibold text-content">{msg}</p>}

      <PageDesignsSwitch isSuper={isSuper} />

      <KpiRow
        loading={loading}
        columns={5}
        items={[
          { label: "Creators with a level", value: nf.format(s.creators ?? 0) },
          { label: "Stars given", value: nf.format(s.stars ?? 0), tone: "info" },
          { label: "In the last 7 days", value: nf.format(s.stars_7d ?? 0), tone: "info" },
          { label: "Stars removed", value: nf.format(s.removed ?? 0), tone: "neutral" },
          { label: "1M+ without Pro", value: nf.format(s.million_without_pro ?? 0), tone: s.million_without_pro > 0 ? "warning" : "success", hint: "They get Pro free" },
        ]}
      />

      <SectionCard eyebrow="Test accounts left out" title="Creators on each level">
        <ul className="grid gap-x-8 gap-y-3 sm:grid-cols-2">
          {LEVELS.map((l) => {
            const n = data?.levels?.find((x: any) => x.level === l.level)?.creators ?? 0;
            return (
              <li key={l.key} className="flex items-center gap-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/level-up/${l.key}.webp`} alt="" width={36} height={36} className="size-9 shrink-0 object-contain" />
                <span className="w-28 shrink-0 text-sm font-semibold text-content">{l.name}</span>
                <span className="h-2 flex-1 overflow-hidden rounded-full bg-surface-muted" aria-hidden>
                  <span className="block h-full rounded-full" style={{ width: `${(n / most) * 100}%`, background: l.tint[1] }} />
                </span>
                <span className="w-10 text-right text-sm font-semibold tabular-nums text-content">{nf.format(n)}</span>
              </li>
            );
          })}
        </ul>
      </SectionCard>

      {open && <StarHistory key={open.user_id} row={open} canManage={canManage} onClose={() => setOpen(null)} onChanged={reload} />}

      <SectionCard
        eyebrow={`${nf.format(data?.total ?? 0)} creators`}
        title="Creators"
        bodyClassName="px-0 sm:px-0"
        action={
          <div className="flex flex-wrap items-center gap-2">
            <SearchBox placeholder="Name, username or email…" onSearch={(q) => { setPage(0); setQuery(q); }} />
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
          onRowClick={(r: any) => setOpen(r)}
          columns={[
            { key: "name", label: "Creator", render: (r: any) => (
              <div className="min-w-0">
                <p className="flex items-center gap-1.5 font-semibold text-content"><span className="truncate">{r.name || "—"}</span>{r.is_test && <Badge size="sm" variant="neutral">Test</Badge>}</p>
                <p className="truncate text-xs text-content-muted">{r.username ? `@${r.username}` : r.email}</p>
              </div>
            ) },
            { key: "level", label: "Level", render: (r: any) => (r.level ? `${r.level} · ${levelByNumber(r.level)?.name}` : "Not verified yet") },
            { key: "followers", label: "Followers", align: "right", render: (r: any) => (r.followers == null ? "—" : levelCount(r.followers)) },
            { key: "stars", label: "Stars", align: "right", render: (r: any) => nf.format(r.stars) },
            { key: "is_pro", label: "Plan", render: (r: any) => (
              r.is_pro ? <Badge size="sm" variant="warning">Pro</Badge>
                : r.instagram >= 1_000_000 ? <Badge size="sm" variant="danger">1M+, give Pro</Badge>
                : <Badge size="sm" variant="neutral">Free</Badge>
            ) },
            { key: "last_star_at", label: "Last star", align: "right", render: (r: any) => (r.last_star_at ? ago(r.last_star_at) : "—") },
            { key: "act", label: "", align: "right", render: (r: any) => (
              <Button variant="surface" size="sm" onClick={(e) => { e.stopPropagation(); setOpen(r); }}>See stars</Button>
            ) },
          ]}
        />
      </SectionCard>
    </AdminPage>
  );
}

function StarHistory({ row, canManage, onClose, onChanged }: { row: any; canManage: boolean; onClose: () => void; onChanged: () => void }) {
  const [data, setData] = useState<{ total: number; rows: any[]; badges?: { key: string; earned_at: string }[]; levels?: { level: number; reached_at: string }[] } | null>(null);
  const [page, setPage] = useState(0);
  const [err, setErr] = useState("");
  const [removing, setRemoving] = useState<number | null>(null);
  const [reason, setReason] = useState("");

  const load = useCallback(async () => {
    const res = await apiFetch<any>(`/api/admin/level-up?user_id=${row.user_id}&offset=${page * 50}`);
    if (res.ok) { setData(res.data); setErr(""); } else setErr(res.error || "Could not load the stars.");
  }, [row.user_id, page]);
  useEffect(() => { void load(); }, [load]);

  const change = async (starId: number, removed: boolean, why?: string) => {
    const res = await apiFetch("/api/admin/level-up", { method: "POST", body: JSON.stringify({ star_id: starId, removed, reason: why }) });
    if (!res.ok) return setErr(res.error || "Could not change that star.");
    setRemoving(null);
    setReason("");
    await load();
    onChanged();
  };

  return (
    <SectionCard
      eyebrow={row.username ? `@${row.username}` : "Creator"}
      title={`${row.name || "Creator"}'s badges and stars`}
      bodyClassName="px-0 sm:px-0"
      action={
        <div className="flex gap-2">
          <Link href={`/dashboard/admin/users/${row.user_id}`} className="inline-flex h-8 items-center rounded-lg px-3 text-sm font-semibold text-content-soft underline-offset-4 hover:underline">Open account</Link>
          <Button variant="surface" size="sm" onClick={onClose}>Close</Button>
        </div>
      }
    >
      {err && <p role="alert" className="px-5 pb-3 text-sm font-semibold text-danger">{err}</p>}
      {removing !== null && (
        <form
          className="flex flex-wrap items-center gap-2 px-5 pb-4"
          onSubmit={(e) => { e.preventDefault(); if (reason.trim()) void change(removing, true, reason.trim()); }}
        >
          <Input autoFocus maxLength={300} className="min-w-60 flex-1" placeholder="Why is this star being removed?" aria-label="Why is this star being removed?" value={reason} onChange={(e) => setReason(e.target.value)} />
          <Button type="submit" variant="brand" size="lg" disabled={!reason.trim()}>Remove star</Button>
          <Button type="button" variant="surface" size="lg" onClick={() => setRemoving(null)}>Cancel</Button>
        </form>
      )}
      {data && !!(data.badges?.length || data.levels?.length) && (
        <ul className="flex flex-wrap gap-x-5 gap-y-1.5 px-5 pb-4 text-sm sm:px-6">
          {(data.levels ?? []).map((l) => (
            <li key={`l${l.level}`}><span className="font-semibold text-content">{levelByNumber(l.level)?.name}</span> <span className="text-content-muted">level {l.level}, reached {earnedDay(l.reached_at)}</span></li>
          ))}
          {(data.badges ?? []).map((b) => (
            <li key={b.key}><span className="font-semibold text-content">{badgeInfo(b.key)?.name ?? b.key}</span> <span className="text-content-muted">earned {earnedDay(b.earned_at)}</span></li>
          ))}
        </ul>
      )}
      <DataTable
        loading={!data && !err}
        rows={data?.rows ?? []}
        total={data?.total}
        page={page}
        onPage={setPage}
        columns={[
          { key: "why", label: "Why", render: (r: any) => (
            <div>
              <p className={r.revoked_at ? "text-content-muted line-through" : "font-semibold text-content"}>{starReason(r)}</p>
              {r.detail?.minutes != null && <p className="text-xs text-content-muted">Answered in {r.detail.minutes} min</p>}
              {r.revoked_at && <p className="text-xs text-content-muted">Removed {ago(r.revoked_at)}{r.revoked_by_name ? ` by ${r.revoked_by_name}` : ""}: {r.revoke_reason}</p>}
            </div>
          ) },
          { key: "points", label: "Stars", align: "right", render: (r: any) => `+${r.points}` },
          { key: "earned_at", label: "When", align: "right", render: (r: any) => ago(r.earned_at) },
          { key: "act", label: "", align: "right", render: (r: any) => (
            !canManage ? null : r.revoked_at
              ? <Button variant="surface" size="sm" onClick={() => void change(r.id, false)}>Give back</Button>
              : <Button variant="surface" size="sm" onClick={() => { setReason(""); setRemoving(r.id); }}>Remove</Button>
          ) },
        ]}
      />
    </SectionCard>
  );
}
