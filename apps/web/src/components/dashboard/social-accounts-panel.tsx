"use client";

/**
 * Every social account a creator has, each with its audience count.
 *
 * Adding one is two steps: name it, then prove it is yours. Until the second is
 * done it is listed here only, marked as hidden from brands.
 */
import { useEffect, useState } from "react";
import { BadgeCheck, ExternalLink, Loader2, Pencil, Plus, RefreshCw, ShieldAlert, Trash2 } from "lucide-react";
import { toast } from "sonner";
import {
  SOCIAL_NETWORKS,
  WHY_VERIFY,
  shortCount,
  socialNetwork,
  socialProfileUrl,
  type CreatorSocial,
  type SocialNetwork,
} from "@influnet/core";
import { apiFetch } from "@/lib/api-client";
import { VerifyAccountSteps } from "@/components/dashboard/verify-account-steps";
import { NetworkMark } from "@/components/icons/social";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { SectionCard } from "@/components/ui/section-card";
import { Skeleton } from "@/components/ui/skeleton";

interface Envelope {
  socials: CreatorSocial[];
  total: number;
  counted?: boolean;
  link_missing?: boolean;
}

const exact = new Intl.NumberFormat("en-IN");

export function SocialAccountsPanel({ onVerified }: { onVerified?: () => void } = {}) {
  const [data, setData] = useState<Envelope | null>(null);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<SocialNetwork | null>(null);
  const [handle, setHandle] = useState("");
  const [verifying, setVerifying] = useState<SocialNetwork | null>(null);
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const [counting, setCounting] = useState<SocialNetwork | null>(null);

  const load = async () => {
    setError("");
    const res = await apiFetch<Envelope>("/api/profile/socials");
    if (res.ok && res.data) setData(res.data);
    else setError(res.error || "Could not load your social accounts");
  };
  useEffect(() => {
    void load();
    // Settings renders after its own data loads, too late for the browser to
    // honour a link to this section by itself.
    if (window.location.hash === "#social-accounts") {
      document.getElementById("social-accounts")?.scrollIntoView({ block: "start" });
    }
  }, []);

  const open = (key: SocialNetwork) => {
    const row = data?.socials.find((s) => s.platform === key);
    setEditing(key);
    setHandle(row?.handle ?? "");
    setVerifying(null);
    setFormError("");
  };

  const readCount = async (key: SocialNetwork) => {
    const net = socialNetwork(key)!;
    setCounting(key);
    const res = await apiFetch<Envelope>("/api/profile/socials", {
      method: "POST",
      body: JSON.stringify({ platform: key }),
    });
    setCounting(null);
    if (!res.ok || !res.data) {
      toast.error(res.error || `Could not read ${net.label}`);
      return;
    }
    setData(res.data);
    if (res.data.counted) toast.success(`${net.label} count updated`);
    else toast.info(`We couldn't read ${net.label} right now. Please try again later.`);
  };

  const save = async () => {
    if (!editing) return;
    const net = socialNetwork(editing)!;
    setSaving(true);
    setFormError("");
    const res = await apiFetch<Envelope>("/api/profile/socials", {
      method: "PUT",
      body: JSON.stringify({ platform: editing, handle }),
    });
    setSaving(false);
    if (!res.ok || !res.data) {
      setFormError(res.error || "Could not save that account");
      return;
    }
    setData(res.data);
    setEditing(null);
    const now = res.data.socials.find((s) => s.platform === editing);
    if (now?.verified) toast.success(`${net.label} saved`);
    else setVerifying(editing);
  };

  const proven = async (key: SocialNetwork) => {
    setVerifying(null);
    toast.success(`${socialNetwork(key)!.label} is verified. Brands can see it now.`);
    await load();
    // Instagram proof also feeds the Verified badge, so let that check run.
    if (key === "instagram") {
      await apiFetch("/api/verification", { method: "POST" }).catch(() => null);
      await load();
    }
    onVerified?.();
  };

  const remove = async (key: SocialNetwork) => {
    const net = socialNetwork(key)!;
    if (!window.confirm(`Remove ${net.label} from your profile?`)) return;
    const res = await apiFetch<Envelope>("/api/profile/socials", {
      method: "DELETE",
      body: JSON.stringify({ platform: key }),
    });
    if (!res.ok || !res.data) {
      toast.error(res.error || "Could not remove that account");
      return;
    }
    setData(res.data);
  };

  const connected = data?.socials ?? [];
  const hidden = connected.filter((s) => !s.verified);
  /** Not proven yet, or proven and the link was taken off Instagram since. */
  const toVerify = (s: CreatorSocial) => !s.verified || (s.platform === "instagram" && !!data?.link_missing);
  const available = SOCIAL_NETWORKS.filter((n) => !connected.some((s) => s.platform === n.key));

  const form = editing && (
    <form
      className="grid gap-3 rounded-xl border border-hairline-strong bg-surface-muted p-4"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <div>
        <Label htmlFor="social-handle">{socialNetwork(editing)!.label} name or link</Label>
        <Input
          id="social-handle"
          autoFocus
          value={handle}
          onChange={(e) => setHandle(e.target.value)}
          placeholder={socialNetwork(editing)!.placeholder}
          autoCapitalize="none"
        />
      </div>
      <p className="text-xs leading-relaxed text-content-muted">
        Next you&apos;ll add your Influnet link to this account to show it&apos;s yours. {WHY_VERIFY.points[0]}
      </p>
      {formError && <p className="text-sm font-semibold text-danger">{formError}</p>}
      <div className="flex gap-2">
        <Button type="submit" variant="brand" disabled={saving || !handle.trim()}>
          {saving && <Loader2 className="animate-spin" />} Continue
        </Button>
        <Button type="button" variant="surface" onClick={() => setEditing(null)}>
          Cancel
        </Button>
      </div>
    </form>
  );

  return (
    <SectionCard
      id="social-accounts"
      className="scroll-mt-20"
      title="Social accounts"
      action={
        data && data.total > 0 ? (
          <span className="text-sm text-content-muted">
            <strong className="font-semibold tabular-nums text-content" title={exact.format(data.total)}>
              {shortCount(data.total)}
            </strong>{" "}
            across {connected.length - hidden.length} {connected.length - hidden.length === 1 ? "network" : "networks"}
          </span>
        ) : undefined
      }
    >
      {error ? (
        <div className="flex items-center justify-between gap-3 text-sm font-semibold text-danger">
          {error}
          <Button variant="surface" size="sm" onClick={load}>
            Try again
          </Button>
        </div>
      ) : !data ? (
        <div className="flex flex-col gap-2">
          <Skeleton className="h-12 w-full rounded-xl" />
          <Skeleton className="h-12 w-full rounded-xl" />
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {hidden.length > 0 && (
            <div className="flex gap-3 rounded-xl bg-warn-soft px-4 py-3">
              <ShieldAlert className="mt-0.5 size-5 shrink-0 text-warn" />
              <div>
                <p className="text-sm font-semibold text-content">
                  {hidden.length === 1
                    ? `${socialNetwork(hidden[0].platform)!.label} is hidden from brands until you verify it`
                    : `${hidden.length} accounts are hidden from brands until you verify them`}
                </p>
                <p className="mt-0.5 text-xs leading-relaxed text-content-soft">{WHY_VERIFY.short}</p>
              </div>
            </div>
          )}
          {connected.length > 0 && (
            <ul className="flex flex-col divide-y divide-hairline">
              {connected.map((s) => {
                const net = socialNetwork(s.platform)!;
                const href = socialProfileUrl(s.platform, s.handle);
                if (editing === s.platform) return <li key={s.platform} className="py-3">{form}</li>;
                return (
                  <li key={s.platform} className="flex flex-col gap-3 py-3 first:pt-0 last:pb-0">
                   <div className="flex items-center gap-3">
                    <NetworkMark network={s.platform} size={32} className="shrink-0" />
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center gap-1.5 text-sm font-semibold text-content">
                        {net.label}
                        {!toVerify(s) && (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-ok">
                            <BadgeCheck className="size-3.5" /> Verified
                          </span>
                        )}
                      </p>
                      {href ? (
                        <a
                          href={href}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex max-w-full items-center gap-1 text-xs text-content-muted hover:text-content"
                        >
                          <span className="truncate">{s.handle}</span>
                          <ExternalLink className="size-3 shrink-0" />
                        </a>
                      ) : (
                        <p className="truncate text-xs text-content-muted">{s.handle}</p>
                      )}
                    </div>
                    <div className="shrink-0 text-right">
                      {toVerify(s) ? (
                        verifying !== s.platform && (
                          <Button variant="brand" size="sm" onClick={() => { setEditing(null); setVerifying(s.platform); }}>
                            {s.verified ? "Add my link" : "Verify"}
                          </Button>
                        )
                      ) : counting === s.platform ? (
                        <p className="flex items-center gap-1.5 text-xs text-content-muted">
                          <Loader2 className="size-3.5 animate-spin" /> Reading count
                        </p>
                      ) : s.followers != null ? (
                        <>
                          <p className="text-sm font-semibold tabular-nums text-content" title={exact.format(s.followers)}>
                            {shortCount(s.followers)}
                          </p>
                          <p className="text-xs text-content-muted">
                            {net.unit}
                            {s.source === "self" && " · added by you"}
                          </p>
                        </>
                      ) : (
                        <button
                          type="button"
                          className="text-xs font-semibold text-brand hover:text-brand-strong"
                          onClick={() => void readCount(s.platform)}
                        >
                          Get count
                        </button>
                      )}
                    </div>
                    <div className="flex shrink-0">
                      {s.verified && s.followers != null && (
                        <Button
                          variant="ghost" size="icon" className="hidden sm:inline-flex"
                          aria-label={`Refresh ${net.label} count`}
                          disabled={counting !== null}
                          onClick={() => void readCount(s.platform)}
                        >
                          <RefreshCw />
                        </Button>
                      )}
                      <Button variant="ghost" size="icon" aria-label={`Edit ${net.label}`} onClick={() => open(s.platform)}>
                        <Pencil />
                      </Button>
                      <Button variant="ghost" size="icon" aria-label={`Remove ${net.label}`} onClick={() => void remove(s.platform)}>
                        <Trash2 />
                      </Button>
                    </div>
                   </div>
                   {verifying === s.platform && toVerify(s) && (
                     <VerifyAccountSteps
                       platform={s.platform}
                       handle={s.handle}
                       onVerified={() => void proven(s.platform)}
                       onClose={() => setVerifying(null)}
                     />
                   )}
                  </li>
                );
              })}
            </ul>
          )}

          {editing && !connected.some((s) => s.platform === editing) && form}

          {available.length > 0 && (
            <div>
              <p className="mb-2 text-xs font-semibold text-content-muted">
                {connected.length ? "Add another" : "Add the networks you post on"}
              </p>
              <div className="flex flex-wrap gap-2">
                {available.map((n) => (
                  <button
                    key={n.key}
                    type="button"
                    aria-pressed={editing === n.key}
                    onClick={() => open(n.key)}
                    className="inline-flex items-center gap-2 rounded-full border border-hairline-strong bg-surface-card py-1.5 pl-2 pr-3 text-sm font-semibold text-content-soft transition-colors hover:bg-surface-muted aria-pressed:border-brand aria-pressed:text-brand-strong"
                  >
                    <NetworkMark network={n.key} size={20} /> {n.label} <Plus className="size-3.5" />
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </SectionCard>
  );
}
