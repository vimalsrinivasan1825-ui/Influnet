"use client";

import * as React from "react";
import {
  AreaChart as RechartsAreaChart,
  BarChart as RechartsBarChart,
  PieChart as RechartsPieChart,
  LineChart as RechartsLineChart,
  Area,
  Bar,
  Pie,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Cell,
} from "recharts";

import { CHART_COLORS, CHART_SINGLE } from "@/lib/chart-palette";

interface ChartConfig {
  [key: string]: { label: string; color: string };
}

const axisTick = { fontSize: 11, fontWeight: 500, fill: "var(--content-muted)" } as const;
const gridStroke = "var(--hairline)";

function fmtCompact(v: number) {
  if (Math.abs(v) >= 1000) return `${(v / 1000).toFixed(v % 1000 === 0 ? 0 : 1)}k`;
  return `${Math.round(v * 100) / 100}`;
}

/**
 * Thin ResponsiveContainer wrapper. Recharts' own mount animation is disabled
 * on the marks below (it can stay stuck clipped when the chart mounts inside a
 * CSS entrance animation); the card's `ds-rise` provides the motion instead.
 */
function AutoResponsive({
  height,
  children,
}: {
  height: number | `${number}%`;
  children: React.ReactElement;
}) {
  return (
    <ResponsiveContainer width="100%" height={height} minWidth={0}>
      {children}
    </ResponsiveContainer>
  );
}

function ChartTooltip({ active, payload, label, config, prefix }: any) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-xl border border-hairline bg-surface-card px-3.5 py-2.5 shadow-[var(--shadow-pop)]">
      {label != null && (
        <div className="mb-1.5 text-xs font-bold text-content">{label}</div>
      )}
      {payload.map((entry: any, idx: number) => (
        <div key={idx} className="flex items-center gap-2 text-xs">
          <span
            className="size-2 rounded-full"
            style={{ background: entry.color || entry.payload?.fill }}
          />
          <span className="text-content-soft">
            {config?.[entry.dataKey]?.label || entry.name || entry.dataKey}
          </span>
          <span className="ml-auto pl-3 font-bold text-content tabular-nums">
            {prefix}
            {typeof entry.value === "number"
              ? entry.value.toLocaleString()
              : entry.value}
          </span>
        </div>
      ))}
    </div>
  );
}

function AreaChart({
  data,
  config,
  xKey = "name",
  areas,
  height = 240,
  prefix,
}: {
  data: any[];
  config: ChartConfig;
  xKey?: string;
  areas: { dataKey: string; color?: string }[];
  height?: number;
  prefix?: string;
}) {
  const gid = React.useId().replace(/:/g, "");
  return (
    <AutoResponsive height={height}>
      <RechartsAreaChart data={data} margin={{ top: 8, right: 8, left: -4, bottom: 0 }}>
        <defs>
          {areas.map((a, i) => {
            const color = a.color ?? config[a.dataKey]?.color ?? (areas.length === 1 ? CHART_SINGLE : CHART_COLORS[i % CHART_COLORS.length]);
            return (
              <linearGradient key={a.dataKey} id={`${gid}-${a.dataKey}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={color} stopOpacity={0.14} />
                <stop offset="100%" stopColor={color} stopOpacity={0} />
              </linearGradient>
            );
          })}
        </defs>
        <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
        <XAxis dataKey={xKey} tick={axisTick} tickLine={false} axisLine={false} dy={4} />
        <YAxis tick={axisTick} tickLine={false} axisLine={false} width={38} tickFormatter={fmtCompact} />
        <Tooltip cursor={{ stroke: "var(--hairline-strong)" }} content={<ChartTooltip config={config} prefix={prefix} />} />
        {areas.map((a, i) => {
          const color = a.color ?? config[a.dataKey]?.color ?? (areas.length === 1 ? CHART_SINGLE : CHART_COLORS[i % CHART_COLORS.length]);
          return (
            <Area
              key={a.dataKey}
              type="monotone"
              dataKey={a.dataKey}
              stroke={color}
              strokeWidth={2}
              fill={`url(#${gid}-${a.dataKey})`}
              dot={false}
              isAnimationActive={false}
              activeDot={{ r: 5, fill: color, strokeWidth: 2, stroke: "var(--surface-card)" }}
            />
          );
        })}
      </RechartsAreaChart>
    </AutoResponsive>
  );
}

function BarChart({
  data,
  config,
  xKey = "name",
  bars,
  height = 240,
  stacked = false,
  prefix,
}: {
  data: any[];
  config: ChartConfig;
  xKey?: string;
  bars: { dataKey: string; color?: string; stackId?: string }[];
  height?: number;
  stacked?: boolean;
  prefix?: string;
}) {
  return (
    <AutoResponsive height={height}>
      <RechartsBarChart data={data} margin={{ top: 8, right: 8, left: -4, bottom: 0 }} barCategoryGap="28%">
        <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
        <XAxis dataKey={xKey} tick={axisTick} tickLine={false} axisLine={false} dy={4} />
        <YAxis tick={axisTick} tickLine={false} axisLine={false} width={38} tickFormatter={fmtCompact} />
        <Tooltip cursor={{ fill: "var(--surface-muted)" }} content={<ChartTooltip config={config} prefix={prefix} />} />
        {bars.map((bar, bi) => (
          <Bar
            key={bar.dataKey}
            dataKey={bar.dataKey}
            // Only the top of a stack is rounded, and a surface line parts its pieces.
            radius={stacked && bi < bars.length - 1 ? 0 : [4, 4, 0, 0]}
            stroke={stacked ? "var(--surface-card)" : undefined}
            strokeWidth={stacked ? 1 : 0}
            maxBarSize={44}
            isAnimationActive={false}
            stackId={stacked ? bar.stackId || "stack" : undefined}
          >
            {data.map((entry, idx) => (
              <Cell
                key={idx}
                fill={entry.fill || bar.color || config[bar.dataKey]?.color || (bars.length === 1 ? CHART_SINGLE : CHART_COLORS[bi % CHART_COLORS.length])}
              />
            ))}
          </Bar>
        ))}
      </RechartsBarChart>
    </AutoResponsive>
  );
}

/** Donut with a centered total; `data` items carry name/value/fill. */
function DonutChart({
  data,
  height = 240,
  centerLabel,
  centerValue,
  prefix,
}: {
  data: { name: string; value: number; fill?: string }[];
  height?: number;
  centerLabel?: string;
  centerValue?: React.ReactNode;
  prefix?: string;
}) {
  const total =
    centerValue ?? data.reduce((sum, d) => sum + (Number(d.value) || 0), 0);
  return (
    <div className="relative" style={{ height }}>
      <AutoResponsive height="100%">
        <RechartsPieChart>
          <Pie
            data={data}
            dataKey="value"
            nameKey="name"
            innerRadius="62%"
            outerRadius="88%"
            paddingAngle={0}
            stroke="var(--surface-card)"
            strokeWidth={2}
            isAnimationActive={false}
          >
            {data.map((entry, idx) => (
              <Cell key={idx} fill={entry.fill || CHART_COLORS[idx % CHART_COLORS.length]} />
            ))}
          </Pie>
          <Tooltip content={<ChartTooltip prefix={prefix} />} />
        </RechartsPieChart>
      </AutoResponsive>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-2xl font-semibold tracking-tight text-content tabular-nums">
          {prefix}
          {typeof total === "number" ? total.toLocaleString() : total}
        </span>
        {centerLabel && (
          <span className="text-xs font-medium text-content-muted">
            {centerLabel}
          </span>
        )}
      </div>
    </div>
  );
}

/** Compact inline trend line, no axes — for stat tiles. */
function Sparkline({
  data,
  dataKey = "value",
  color = CHART_SINGLE,
  height = 40,
}: {
  data: any[];
  dataKey?: string;
  color?: string;
  height?: number;
}) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <RechartsLineChart data={data} margin={{ top: 4, right: 2, left: 2, bottom: 0 }}>
        <Line
          type="monotone"
          dataKey={dataKey}
          stroke={color}
          strokeWidth={2}
          dot={false}
          isAnimationActive={false}
        />
      </RechartsLineChart>
    </ResponsiveContainer>
  );
}

/** Legend chips with per-series totals. */
function ChartLegend({
  items,
}: {
  items: { label: string; color: string; value?: React.ReactNode }[];
}) {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-2">
      {items.map((item) => (
        <div key={item.label} className="flex items-center gap-1.5">
          <span className="size-2 rounded-full" style={{ background: item.color }} />
          <span className="text-xs font-medium text-content-soft">{item.label}</span>
          {item.value != null && (
            <span className="text-xs font-bold text-content tabular-nums">
              {item.value}
            </span>
          )}
        </div>
      ))}
    </div>
  );
}

/**
 * Parts of one whole as a single stacked bar, each part named with its exact
 * value underneath — the bar gives the shape, the list gives the numbers.
 */
function MixBar({
  parts,
  format = (v: number) => v.toLocaleString("en-IN"),
  empty = "Nothing yet.",
}: {
  parts: { label: string; value: number; color?: string; note?: string }[];
  format?: (v: number) => string;
  empty?: string;
}) {
  const total = parts.reduce((sum, p) => sum + Math.max(0, p.value), 0);
  if (total === 0) return <p className="py-6 text-center text-sm text-content-muted">{empty}</p>;
  const painted = parts.map((p, i) => ({ ...p, color: p.color ?? CHART_COLORS[i % CHART_COLORS.length], share: (Math.max(0, p.value) / total) * 100 }));
  return (
    <div className="flex flex-col gap-4">
      <div className="flex h-3 gap-0.5 overflow-hidden rounded-full" aria-hidden>
        {painted.filter((p) => p.value > 0).map((p) => (
          <div key={p.label} title={`${p.label}: ${format(p.value)}`} style={{ flexGrow: p.share, flexBasis: 0, minWidth: 4, background: p.color }} />
        ))}
      </div>
      <ul className="flex flex-col gap-2.5">
        {painted.map((p) => (
          <li key={p.label} className="flex items-baseline gap-2.5 text-sm">
            <span className="size-2.5 shrink-0 translate-y-px rounded-full" style={{ background: p.color }} aria-hidden />
            <span className="min-w-0 flex-1 text-content-soft">
              {p.label}
              {p.note && <span className="text-content-muted"> · {p.note}</span>}
            </span>
            <span className="font-semibold text-content tabular-nums">{format(p.value)}</span>
            <span className="w-10 text-right text-xs text-content-muted tabular-nums">{Math.round(p.share)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Each measure for this period against the one before, as two thin bars. */
function CompareBars({
  rows,
  format = (v: number) => v.toLocaleString("en-IN"),
}: {
  rows: { label: string; current: number; previous: number }[];
  format?: (v: number) => string;
}) {
  const max = Math.max(1, ...rows.flatMap((r) => [r.current, r.previous]));
  return (
    <div className="flex flex-col gap-5">
      <ChartLegend items={[{ label: "This period", color: CHART_COLORS[0] }, { label: "The period before", color: "var(--hairline-strong)" }]} />
      {rows.map((r) => (
        <div key={r.label} className="flex flex-col gap-1.5">
          <span className="text-sm text-content-soft">{r.label}</span>
          {([["This period", r.current, CHART_COLORS[0], "font-semibold text-content"], ["The period before", r.previous, "var(--hairline-strong)", "text-content-muted"]] as const).map(
            ([when, value, color, text]) => (
              <div key={when} className="flex items-center gap-3" title={`${r.label}, ${when.toLowerCase()}: ${format(value)}`}>
                <div className="h-2 flex-1">
                  <div className="h-full rounded-r-[4px]" style={{ width: `${(value / max) * 100}%`, background: color }} />
                </div>
                <span className={`w-16 shrink-0 text-right text-xs tabular-nums ${text}`}>
                  <span className="sr-only">{when}: </span>
                  {format(value)}
                </span>
              </div>
            ),
          )}
        </div>
      ))}
    </div>
  );
}

/** How far one count goes into another, e.g. verified out of all creators. */
function Meter({ label, value, max }: { label: string; value: number; max: number }) {
  const share = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="text-content-soft">{label}</span>
        <span className="tabular-nums">
          <span className="font-semibold text-content">{value.toLocaleString("en-IN")}</span>
          <span className="text-content-muted"> of {max.toLocaleString("en-IN")} · {Math.round(share)}%</span>
        </span>
      </div>
      <div role="meter" aria-label={label} aria-valuenow={value} aria-valuemin={0} aria-valuemax={max} className="h-2 overflow-hidden rounded-full" style={{ background: "color-mix(in oklab, var(--series-1, #2a78d6) 18%, transparent)" }}>
        <div className="h-full rounded-full" style={{ width: `${share}%`, background: CHART_COLORS[0] }} />
      </div>
    </div>
  );
}

export {
  MixBar,
  CompareBars,
  Meter,
  AreaChart,
  BarChart,
  DonutChart,
  Sparkline,
  ChartLegend,
  CHART_COLORS,
  CHART_SINGLE,
};
export type { ChartConfig };
