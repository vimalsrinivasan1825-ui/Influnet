import * as React from "react";
import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { Figure } from "@/components/ui/figure";
import { Sparkline } from "@/components/ui/chart";

type Tone = "brand" | "success" | "warning" | "info" | "neutral";

/**
 * A single headline metric.
 *
 * Deliberately plain: a label, the number, an optional delta and hint. The
 * coloured edge bar and tinted icon chip it used to carry told the reader
 * nothing (the tone was chosen per tile for variety, not meaning) and were
 * most of why a row of these looked generated. `tone` is still accepted so
 * existing callers compile; it no longer paints the tile.
 */
function StatCard({
  label,
  value,
  hint,
  icon,
  delta,
  trend,
  className,
}: {
  label: string;
  value: React.ReactNode;
  hint?: string;
  icon?: React.ReactNode;
  tone?: Tone;
  /** `bad` sets the colour when up is not good news; without it, up is good. */
  delta?: { value: string; direction: "up" | "down"; bad?: boolean };
  /** Day-by-day values over the same period, drawn as a small line. */
  trend?: number[];
  className?: string;
}) {
  return (
    <div
      data-slot="stat"
      className={cn(
        "flex flex-col rounded-xl border border-hairline bg-surface-card p-4 shadow-[var(--shadow-card)]",
        className,
      )}
    >
      <div className="flex items-start gap-1.5 text-content-muted">
        {icon && <span className="mt-[0.2rem] flex shrink-0 [&_svg]:size-3.5">{icon}</span>}
        <p data-slot="stat-label" className="text-[0.8125rem] font-medium leading-snug text-content-soft">{label}</p>
      </div>
      <div data-slot="stat-value-row" className="mt-2.5 flex items-baseline gap-2">
        <span data-slot="stat-value" className="text-[1.625rem] font-semibold leading-none tracking-[-0.02em] text-content">
          <Figure value={value} />
        </span>
        {delta && (
          <span
            className={cn(
              "inline-flex items-center gap-0.5 text-xs font-medium tabular-nums",
              (delta.bad ?? delta.direction === "down") ? "text-danger" : "text-ok",
            )}
          >
            {delta.direction === "up" ? (
              <ArrowUpRight className="size-3.5" />
            ) : (
              <ArrowDownRight className="size-3.5" />
            )}
            {delta.value}
          </span>
        )}
      </div>
      {hint && <p className="mt-1.5 text-xs text-content-muted">{hint}</p>}
      {trend && trend.length > 1 && (
        <div className="mt-auto pt-3" aria-hidden>
          <Sparkline data={trend.map((value) => ({ value }))} height={32} color="var(--series-1, #2a78d6)" />
        </div>
      )}
    </div>
  );
}

export { StatCard };
