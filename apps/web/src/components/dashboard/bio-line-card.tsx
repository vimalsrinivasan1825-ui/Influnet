"use client";

/**
 * "Add this line to your bio": for a creator whose Instagram bio we have read and
 * found without it. Copied or closed, it stays away for a week.
 */
import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { Card } from "@/components/ui/card";
import { CopyForBio } from "@/components/verification/copy-for-bio";

const WEEK = 7 * 24 * 60 * 60 * 1000;
const KEY = "influnet-bio-line-snoozed";

export function BioLineCard({ link }: { link: string }) {
  // Hidden until storage has been read, so a closed card never flashes.
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let at = 0;
    try {
      at = Number(localStorage.getItem(KEY) ?? 0);
    } catch {
      /* storage blocked: show it */
    }
    setOpen(Date.now() - at > WEEK);
  }, []);
  const snooze = () => {
    try {
      localStorage.setItem(KEY, String(Date.now()));
    } catch {
      /* it will simply come back sooner */
    }
  };
  if (!open) return null;
  return (
    <Card className="flex flex-col gap-3 p-4 sm:p-5">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold text-content">Add this line to your Instagram bio</p>
          <p className="text-xs text-content-soft">
            It tells brands to reach you here. We look for it whenever your follower count updates.
          </p>
        </div>
        <button
          type="button"
          aria-label="Close for a week"
          onClick={() => {
            snooze();
            setOpen(false);
          }}
          className="shrink-0 rounded-lg p-1.5 text-content-muted hover:bg-surface-muted hover:text-content"
        >
          <X className="size-4" />
        </button>
      </div>
      <CopyForBio link={link} onCopied={snooze} />
    </Card>
  );
}
