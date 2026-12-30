"use client";

/**
 * "How to verify" — the guide animation in a modal, with the two actions it
 * teaches wired to the real thing: copy the actual profile link, and jump
 * straight to the ownership panel. A guide that leaves you to go and find the
 * button yourself is half a guide.
 */

import { useEffect, useMemo } from "react";
import { ShieldCheck, X } from "lucide-react";
import { verifyGuideHtml } from "@influnet/core";
import { Button } from "@/components/ui/button";
import { CopyForBio } from "./copy-for-bio";

export function VerifyGuideModal({
  open,
  onClose,
  profileUrl,
  handle,
  name,
}: {
  open: boolean;
  onClose: () => void;
  /** Full link that goes in the bio. */
  profileUrl: string;
  handle: string;
  name: string;
}) {
  const html = useMemo(
    () =>
      verifyGuideHtml({
        phone: typeof navigator !== "undefined" && /android/i.test(navigator.userAgent) ? "android" : "ios",
        link: profileUrl,
        handle,
        name,
        base: typeof window === "undefined" ? "" : window.location.origin,
      }),
    [profileUrl, handle, name],
  );

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    // Don't let the dashboard scroll behind the modal.
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", onKey); document.body.style.overflow = prev; };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="How to verify your Instagram"
      onClick={onClose}
    >
      <div
        className="flex w-full max-w-md flex-col overflow-hidden rounded-2xl border border-hairline bg-surface-card shadow-[var(--shadow-raised)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-hairline px-5 py-3.5">
          <div className="min-w-0">
            <p className="text-sm font-extrabold text-content">How to verify</p>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="rounded-lg p-2 text-content-muted transition-colors hover:bg-surface-muted hover:text-content"
            >
              <X className="size-4" />
            </button>
          </div>
        </div>

        <div className="p-4">
          <iframe title="How to verify your Instagram" srcDoc={html} className="block h-[min(520px,60vh)] w-full border-0" />

          <p className="mt-3 rounded-lg bg-surface-muted px-3 py-2 text-xs leading-relaxed text-content-soft">
            We never ask for your password. Your link is what proves the account is yours, so nobody
            else can add it to their profile. Leave it there: it is the page you want brands to see.
          </p>

          <div className="mt-4">
            <CopyForBio link={profileUrl} />
          </div>

          <div className="mt-4 flex flex-col gap-2 sm:flex-row">
            <Button
              variant="brand"
              size="sm"
              className="flex-1"
              onClick={() => {
                onClose();
                document.getElementById("social-accounts")?.scrollIntoView({ behavior: "smooth", block: "center" });
              }}
            >
              <ShieldCheck className="size-4" /> Verify now
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
