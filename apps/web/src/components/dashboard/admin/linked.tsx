"use client";

/** A website, email or phone number in the console is something you can press. */
import type { ReactNode } from "react";

export function webHref(value: string): string | null {
  const v = value.trim();
  if (/\s/.test(v)) return null;
  if (/^https?:\/\//i.test(v)) return v;
  // "brand.com" as typed at signup. Never "javascript:" or any other scheme.
  return /^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}([/?#].*)?$/i.test(v) ? `https://${v}` : null;
}

export function Linked({ field, value }: { field: string; value: unknown }) {
  if (value === null || value === undefined || value === "") return <>—</>;
  if (typeof value !== "string") return <>{value as ReactNode}</>;
  const href = /email/.test(field) && value.includes("@")
    ? `mailto:${value}`
    : /phone/.test(field) && /^\+?[\d\s-]{7,}$/.test(value)
      ? `tel:${value.replace(/[\s-]/g, "")}`
      : /website|url|link/.test(field) || /^https?:\/\//i.test(value)
        ? webHref(value)
        : null;
  if (!href) return <>{value}</>;
  return (
    <a
      href={href}
      target={href.startsWith("http") ? "_blank" : undefined}
      rel="noopener noreferrer"
      onClick={(e) => e.stopPropagation()}
      className="font-medium text-brand [overflow-wrap:anywhere] hover:underline"
    >
      {value}
    </a>
  );
}
