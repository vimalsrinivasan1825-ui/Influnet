"use client";

/** Small form pieces shared by the console screens that take typed-in records. */
import * as React from "react";
import { Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export type Options = Record<string, string>;

export function Labeled({ label, className, children }: { label: string; className?: string; children: React.ReactNode }) {
  return (
    <label className={cn("flex min-w-0 flex-col gap-1 text-xs font-semibold text-content-soft", className)}>
      {label}
      {children}
    </label>
  );
}

export function Select({
  value, onChange, options, all, compact, ...rest
}: {
  value: string;
  onChange: (v: string) => void;
  options: Options;
  /** Label of an extra "no filter" choice, whose value is "". */
  all?: string;
  compact?: boolean;
} & Omit<React.SelectHTMLAttributes<HTMLSelectElement>, "value" | "onChange">) {
  return (
    <select
      {...rest}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={cn(
        "rounded-lg border border-hairline-strong bg-surface-card py-0 pl-2.5 pr-7 font-semibold text-content-soft",
        compact ? "h-8 text-xs" : "h-10 w-full text-sm",
      )}
    >
      {all && <option value="">{all}</option>}
      {Object.entries(options).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
    </select>
  );
}

export function SearchBox({ placeholder, onSearch }: { placeholder: string; onSearch: (q: string) => void }) {
  const [text, setText] = React.useState("");
  return (
    <form onSubmit={(e) => { e.preventDefault(); onSearch(text.trim()); }} className="flex items-center gap-1.5">
      <Input value={text} onChange={(e) => setText(e.target.value)} placeholder={placeholder} aria-label={placeholder} className="h-8 w-44 text-xs" />
      <Button type="submit" variant="surface" size="sm" aria-label="Search"><Search /></Button>
    </form>
  );
}

/** "1,250.50" → 125050 paise, or null when it is not an amount above zero. */
export function toPaise(text: string): number | null {
  const clean = text.replace(/[₹,\s]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return null;
  const paise = Math.round(Number(clean) * 100);
  return paise > 0 ? paise : null;
}

/** "" → null, digits → a number, anything else → undefined (not a number). */
export function toCount(text: string): number | null | undefined {
  const clean = text.replace(/[,\s]/g, "");
  if (!clean) return null;
  return /^\d+$/.test(clean) ? Number(clean) : undefined;
}
