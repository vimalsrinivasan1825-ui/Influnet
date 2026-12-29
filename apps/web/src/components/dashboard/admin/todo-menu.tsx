"use client";

/** The top bar's "how much is waiting", on every console page, and what each one is. */
import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronRight, ClipboardList } from "lucide-react";
import { useAdminData } from "@/lib/admin-store";
import { ago, nf } from "@/components/dashboard/admin/kit";
import { cn } from "@/lib/utils";

interface Item {
  key: string;
  label: string;
  href: string;
  count: number | null;
  oldestAt: string | null;
}

export function TodoMenu() {
  const { data, reload } = useAdminData<{ items: Item[] }>("/api/admin/todo");
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  useEffect(() => setOpen(false), [pathname]);
  // A console left open keeps itself up to date. Nothing is asked while the tab is hidden.
  useEffect(() => {
    const t = setInterval(() => document.visibilityState === "visible" && void reload(), 60_000);
    return () => clearInterval(t);
  }, [reload]);
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [open]);

  if (!data?.items.length) return null;
  const waiting = data.items.filter((i) => i.count === null || i.count > 0);
  const total = waiting.reduce((sum, i) => sum + (i.count ?? 0), 0);

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label={total ? `${total} waiting for you` : "Nothing waiting"}
        className={cn(
          "flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-sm font-semibold transition-colors",
          total ? "border-warn/40 bg-warn-soft text-warn" : "border-hairline text-content-soft hover:bg-surface-muted",
        )}
      >
        <ClipboardList className="size-4" />
        <span className="tabular-nums">{nf.format(total)}</span>
        <span className="hidden sm:inline">waiting</span>
      </button>

      {open && (
        <>
          <button type="button" aria-label="Close" tabIndex={-1} className="fixed inset-0 z-40 cursor-default" onClick={() => setOpen(false)} />
          <div className="fixed inset-x-3 top-16 z-50 overflow-hidden rounded-2xl border border-hairline bg-surface-card shadow-[var(--shadow-pop)] sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-[22rem]">
            <p className="border-b border-hairline px-4 py-3 text-sm font-semibold text-content">Waiting for you</p>
            {waiting.length === 0 ? (
              <p className="px-4 py-6 text-center text-sm text-content-muted">Nothing is waiting. Every queue is clear.</p>
            ) : (
              <ul className="max-h-[60vh] divide-y divide-hairline overflow-y-auto">
                {waiting.map((i) => (
                  <li key={i.key}>
                    <Link href={i.href} onClick={() => setOpen(false)} className="flex items-center gap-3 px-4 py-3 hover:bg-surface-muted">
                      <span className="w-9 shrink-0 text-lg font-semibold tabular-nums text-content">{i.count ?? "?"}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium text-content">{i.label}</span>
                        {i.oldestAt && <span className="block text-xs text-content-muted">Oldest {ago(i.oldestAt)}</span>}
                      </span>
                      <ChevronRight className="size-4 shrink-0 text-content-muted" />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </div>
  );
}
