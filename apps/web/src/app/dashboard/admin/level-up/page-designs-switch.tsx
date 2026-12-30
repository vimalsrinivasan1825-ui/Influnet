"use client";

/** Who gets page designs (migration 255). Only a super admin can change it. */
import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "@/lib/api-client";
import { Button, SectionCard } from "@/components/dashboard/admin/kit";

type Mode = "off" | "test" | "everyone";

const MODES: { key: Mode; label: string; says: string; ask: string }[] = [
  { key: "off", label: "Off", says: "Every public page looks as it always has.", ask: "Turn page designs off? Every public page goes back to the usual look. Creators keep their choice for next time." },
  { key: "test", label: "Test accounts", says: "Only test accounts can choose a design, and only their pages show one.", ask: "Open page designs to test accounts only? Other creators' pages show the usual look." },
  { key: "everyone", label: "Everyone", says: "Creators with a verified Instagram can put a design on their public page.", ask: "Open page designs to every creator? Their visitors, signed in or not, will see the design they choose." },
];

export function PageDesignsSwitch({ isSuper }: { isSuper: boolean }) {
  const [mode, setMode] = useState<Mode | null | undefined>(undefined);
  const [msg, setMsg] = useState("");

  const load = useCallback(async () => {
    const res = await apiFetch<{ mode: Mode | null }>("/api/admin/level-up/designs");
    if (res.ok) setMode(res.data?.mode ?? null);
    else setMsg(res.error || "Could not load page designs.");
  }, []);
  useEffect(() => { void load(); }, [load]);

  const change = async (next: (typeof MODES)[number]) => {
    if (!window.confirm(next.ask)) return;
    setMsg("");
    const res = await apiFetch("/api/admin/level-up/designs", { method: "PATCH", body: JSON.stringify({ mode: next.key }) });
    if (!res.ok) return setMsg(res.error || "Could not change the switch.");
    setMode(next.key);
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
      {msg && <p role="alert" className="mt-2 text-sm font-semibold text-danger">{msg}</p>}
    </SectionCard>
  );
}
