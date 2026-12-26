"use client";

/**
 * What a creator copies to prove an account is theirs: the ready-made bio text
 * with their link, and the link by itself. Two, because a Links or Website box
 * accepts only a web address; pasting the text there is refused.
 */
import { useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";
import { BIO_LINE, bioText } from "@influnet/core";
import { Button } from "@/components/ui/button";

export function CopyForBio({ link, place = "Instagram links", onCopied }: { link: string; place?: string; onCopied?: () => void }) {
  const [copied, setCopied] = useState<"text" | "link" | null>(null);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(null), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  const shown = link.replace(/^https?:\/\//, "");
  const rows = [
    { key: "text", label: "For your bio: text and link", lines: [BIO_LINE, shown], value: bioText(link) },
    { key: "link", label: `For your ${place}: link only`, lines: [shown], value: link },
  ] as const;

  return (
    <div className="flex flex-col gap-3">
      {rows.map((row) => (
        <div key={row.key}>
          <p className="mb-1 text-xs text-content-soft">{row.label}</p>
          <div className="flex items-center gap-2 rounded-lg border border-hairline bg-surface-card py-1.5 pl-3 pr-1.5">
            <div className="min-w-0 flex-1 break-words text-xs leading-relaxed text-content">
              {link ? row.lines.map((line) => <p key={line}>{line}</p>) : "Getting your link…"}
            </div>
            <Button
              type="button"
              variant="surface"
              size="sm"
              className="shrink-0"
              disabled={!link}
              aria-label={`Copy. ${row.label}`}
              onClick={() =>
                // Blocked clipboard: the text is on screen to select.
                void navigator.clipboard?.writeText(row.value).then(() => {
                  setCopied(row.key);
                  onCopied?.();
                }, () => {})
              }
            >
              {copied === row.key ? <Check /> : <Copy />} {copied === row.key ? "Copied" : "Copy"}
            </Button>
          </div>
        </div>
      ))}
    </div>
  );
}
