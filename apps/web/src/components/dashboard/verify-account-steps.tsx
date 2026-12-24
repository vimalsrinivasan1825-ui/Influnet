"use client";

/**
 * Proving one social account is yours: copy your Influnet link, add it to that
 * account, come back and check. Same steps for every network; the wording comes
 * from ownershipGuide() so web, app and server errors agree.
 */
import { useEffect, useState } from "react";
import { Check, Copy, ExternalLink, Loader2, PlayCircle, ShieldCheck } from "lucide-react";
import { WHY_VERIFY, ownershipGuide, socialNetwork, type SocialNetwork } from "@influnet/core";
import { apiFetch } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { VerifyGuideModal } from "@/components/verification/verify-guide-modal";

export function VerifyAccountSteps({
  platform,
  handle,
  onVerified,
  onClose,
}: {
  platform: SocialNetwork;
  handle: string;
  onVerified: () => void;
  onClose: () => void;
}) {
  const net = socialNetwork(platform)!;
  const guide = ownershipGuide(platform)!;
  const [link, setLink] = useState("");
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    void (async () => {
      const res = await apiFetch<{ profile_url: string; already_verified?: boolean }>("/api/verification/ownership", {
        method: "POST",
        body: JSON.stringify({ action: "initiate", platform, handle }),
      });
      if (!live) return;
      if (!res.ok || !res.data) return setError(res.error || "Could not start. Please try again.");
      if (res.data.already_verified) return onVerified();
      setLink(res.data.profile_url);
    })();
    return () => {
      live = false;
    };
    // Starts once per account (and per "Try again"), not on every parent render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [platform, handle, attempt]);

  const check = async () => {
    setChecking(true);
    setError("");
    const res = await apiFetch<{ verified: boolean; message?: string }>("/api/verification/ownership", {
      method: "POST",
      body: JSON.stringify({ action: "confirm", platform, handle }),
    }).catch(() => null);
    setChecking(false);
    if (res?.ok && res.data?.verified) return onVerified();
    setError(res?.data?.message || res?.error || "We couldn't check just now. Please try again in a minute.");
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      /* clipboard blocked: the link is on screen to select */
    }
  };

  return (
    <div className="flex flex-col gap-4 rounded-xl border border-hairline-strong bg-surface-muted p-4">
      <div className="flex gap-3">
        <ShieldCheck className="mt-0.5 size-5 shrink-0 text-brand" />
        <div>
          <p className="text-sm font-semibold text-content">{WHY_VERIFY.title}</p>
          <ul className="mt-1 flex list-disc flex-col gap-1 pl-4 text-xs leading-relaxed text-content-soft">
            {WHY_VERIFY.points.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </div>
      </div>

      <div>
        <p className="mb-1.5 text-xs font-semibold text-content">1. Copy your Influnet link</p>
        <div className="flex items-center gap-2 rounded-lg border border-hairline bg-surface-card py-1.5 pl-3 pr-1.5">
          <code className="min-w-0 flex-1 truncate text-xs text-content">{link || "Getting your link…"}</code>
          <Button type="button" variant="surface" size="sm" disabled={!link} onClick={copy}>
            {copied ? <Check /> : <Copy />} {copied ? "Copied" : "Copy"}
          </Button>
        </div>
      </div>

      <div>
        <p className="mb-1.5 text-xs font-semibold text-content">2. Add it to your {guide.place}</p>
        <ol className="flex list-decimal flex-col gap-1 pl-4 text-xs leading-relaxed text-content-soft">
          {guide.steps.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ol>
        <div className="mt-2.5 flex flex-wrap gap-2">
          <a
            href={guide.editUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand hover:text-brand-strong"
          >
            Open {net.label} <ExternalLink className="size-3.5" />
          </a>
          {platform === "instagram" && link && (
            <button
              type="button"
              onClick={() => setGuideOpen(true)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand hover:text-brand-strong"
            >
              <PlayCircle className="size-3.5" /> Show me how
            </button>
          )}
        </div>
      </div>

      <div>
        <p className="mb-1.5 text-xs font-semibold text-content">3. Come back and check</p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="brand" disabled={!link || checking} onClick={check}>
            {checking ? <Loader2 className="animate-spin" /> : <ShieldCheck />}
            {checking ? `Checking ${net.label}…` : "I've added it, verify"}
          </Button>
          <Button type="button" variant="surface" disabled={checking} onClick={onClose}>
            Later
          </Button>
        </div>
        {checking && <p className="mt-2 text-xs text-content-muted">This can take up to a minute.</p>}
        {error && (
          <p role="alert" className="mt-2 text-xs font-semibold leading-relaxed text-danger">
            {error}{" "}
            {!link && (
              <button type="button" className="underline" onClick={() => { setError(""); setAttempt((n) => n + 1); }}>
                Try again
              </button>
            )}
          </p>
        )}
      </div>

      {guideOpen && (
        <VerifyGuideModal
          open
          onClose={() => setGuideOpen(false)}
          profileUrl={link}
          displayUrl={link.replace(/^https?:\/\//, "")}
          handle={handle.replace(/^@/, "")}
          name="Your name"
        />
      )}
    </div>
  );
}
