"use client";

/** Who gets page designs and what each costs in stars (migrations 255 and 259). Only a super admin can change it. */
import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "@/lib/api-client";
import { Button, SectionCard } from "@/components/dashboard/admin/kit";

const NAMES: Record<string, string> = { studio: "Studio", cover: "Cover", bento: "Bento", night: "Night", post: "Postcard", story: "Story", gallery: "Gallery", spotlight: "Spotlight" };

type Mode = "off" | "test" | "everyone";

const MODES: { key: Mode; label: string; says: string; ask: string }[] = [
  { key: "off", label: "Off", says: "Every public page looks as it always has.", ask: "Turn page designs off? Every public page goes back to the usual look. Creators keep their choice for next time." },
  { key: "test", label: "Test accounts", says: "Only test accounts can choose a design, and only their pages show one.", ask: "Open page designs to test accounts only? Other creators' pages show the usual look." },
  { key: "everyone", label: "Everyone", says: "Creators with a verified Instagram can put a design on their public page.", ask: "Open page designs to every creator? Their visitors, signed in or not, will see the design they choose." },
];

export function PageDesignsSwitch({ isSuper }: { isSuper: boolean }) {
  const [mode, setMode] = useState<Mode | null | undefined>(undefined);
  const [msg, setMsg] = useState("");
  const [designs, setDesigns] = useState<{ key: string; stars: number | null; available: boolean }[]>([]);
  const [price, setPrice] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    const res = await apiFetch<{ mode: Mode | null; designs: { key: string; stars: number | null; available: boolean }[] }>("/api/admin/level-up/designs");
    if (res.ok) {
      setMode(res.data?.mode ?? null);
      setDesigns(res.data?.designs ?? []);
      setPrice({});
    } else setMsg(res.error || "Could not load page designs.");
  }, []);
  useEffect(() => { void load(); }, [load]);

  const change = async (next: (typeof MODES)[number]) => {
    if (!window.confirm(next.ask)) return;
    setMsg("");
    const res = await apiFetch("/api/admin/level-up/designs", { method: "PATCH", body: JSON.stringify({ mode: next.key }) });
    if (!res.ok) return setMsg(res.error || "Could not change the switch.");
    setMode(next.key);
  };

  const savePrice = async (design: string) => {
    setMsg("");
    const res = await apiFetch("/api/admin/level-up/designs", { method: "PATCH", body: JSON.stringify({ design, stars: Number(price[design]) }) });
    if (!res.ok) return setMsg(res.error || "Could not change the price.");
    void load();
  };

  const current = MODES.find((m) => m.key === mode);

  return (
    <SectionCard eyebrow="Public page" title={current ? `Page designs: ${current.label.toLowerCase()}` : "Page designs"}>
      <p className="text-sm text-content-soft">
        {current?.says ?? (mode === null ? "This database has no page designs yet (migration 255)." : "Loading…")}
        {current && !isSuper && " Only a super admin can change this."}
      </p>
      {current && isSuper && (
        <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Who gets page designs">
          {MODES.map((m) => (
            <Button key={m.key} variant={m.key === mode ? "brand" : "surface"} size="lg" aria-pressed={m.key === mode} disabled={m.key === mode} onClick={() => void change(m)}>
              {m.label}
            </Button>
          ))}
        </div>
      )}
      {current && designs.length > 0 && (
        <ul className="mt-4 flex flex-col gap-2 text-sm">
          {designs.map((d) => (
            <li key={d.key} className="flex min-h-9 flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-content">{NAMES[d.key] ?? d.key}</span>
              {!d.available ? <span className="text-content-muted">Coming soon</span> : isSuper ? (
                <form className="flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); void savePrice(d.key); }}>
                  <input
                    type="number" min={0} max={10000} step={1} aria-label={`Stars for ${NAMES[d.key] ?? d.key}`}
                    className="h-9 w-24 rounded-lg border border-hairline-strong bg-surface-card px-2 tabular-nums text-content"
                    value={price[d.key] ?? String(d.stars ?? 0)} onChange={(e) => setPrice((p) => ({ ...p, [d.key]: e.target.value }))}
                  />
                  <span className="text-content-soft">stars</span>
                  <Button type="submit" variant="surface" size="lg" disabled={!price[d.key] || Number(price[d.key]) === d.stars}>Save</Button>
                </form>
              ) : <span className="tabular-nums text-content-soft">{d.stars ? `${d.stars} stars` : "Free"}</span>}
            </li>
          ))}
        </ul>
      )}
      {current && <p className="mt-3 text-sm text-content-muted">There are 18 more, one per topic. They are free once a creator verifies Instagram and fills in their profile.</p>}
      {msg && <p role="alert" className="mt-2 text-sm font-semibold text-danger">{msg}</p>}
    </SectionCard>
  );
}
