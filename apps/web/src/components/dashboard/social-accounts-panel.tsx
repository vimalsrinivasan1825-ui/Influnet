"use client";

/**
 * Every social account a creator has, each with its audience count.
 *
 * Counts we read from the network say so. Counts the creator typed say "added
 * by you", because brands see that difference on the public profile too.
 */
import { useEffect, useState } from "react";
import { ExternalLink, Loader2, Pencil, Plus, RefreshCw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import {
  SOCIAL_NETWORKS,
  parseCount,
  shortCount,
  socialNetwork,
  socialProfileUrl,
  type CreatorSocial,
  type SocialNetwork,
} from "@influnet/core";
import { apiFetch } from "@/lib/api-client";
import { NetworkMark } from "@/components/icons/social";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { SectionCard } from "@/components/ui/section-card";
import { Skeleton } from "@/components/ui/skeleton";

interface Envelope {
  socials: CreatorSocial[];
  total: number;
  counted?: boolean;
}

const exact = new Intl.NumberFormat("en-IN");

export function SocialAccountsPanel() {
  const [data, setData] = useState<Envelope | null>(null);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<SocialNetwork | null>(null);
  const [handle, setHandle] = useState("");
  const [count, setCount] = useState("");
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
  }, []);

  const open = (key: SocialNetwork) => {
    const row = data?.socials.find((s) => s.platform === key);
    setEditing(key);
    setHandle(row?.handle ?? "");
    setCount(row?.source === "self" && row.followers != null ? String(row.followers) : "");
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
    else toast.info(`We couldn't read ${net.label} right now. You can add the count yourself.`);
  };

  const save = async () => {
    if (!editing) return;
    const net = socialNetwork(editing)!;
    const followers = count.trim() ? parseCount(count) : null;
    if (count.trim() && followers == null) {
      setFormError("Enter the count as a number, like 12500 or 12.5K.");
      return;
    }
    const before = data?.socials.find((s) => s.platform === editing);
    setSaving(true);
    setFormError("");
    const res = await apiFetch<Envelope>("/api/profile/socials", {
      method: "PUT",
      body: JSON.stringify({ platform: editing, handle, followers }),
    });
    setSaving(false);
    if (!res.ok || !res.data) {
      setFormError(res.error || "Could not save that account");
      return;
    }
    setData(res.data);
    setEditing(null);
    const now = res.data.socials.find((s) => s.platform === editing);
    if (net.counted && now?.source !== "platform" && before?.handle !== now?.handle) void readCount(editing);
    else toast.success(`${net.label} saved`);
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
  const available = SOCIAL_NETWORKS.filter((n) => !connected.some((s) => s.platform === n.key));

  const form = editing && (
    <form
      className="grid gap-3 rounded-xl border border-hairline-strong bg-surface-muted p-4 sm:grid-cols-[1fr_11rem]"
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
      <div>
        <Label htmlFor="social-count">{socialNetwork(editing)!.counted ? "Count (optional)" : "Your count"}</Label>
        <Input id="social-count" value={count} onChange={(e) => setCount(e.target.value)} placeholder="e.g. 12.5K" />
      </div>
      <p className="text-xs text-content-muted sm:col-span-2">
        {socialNetwork(editing)!.counted
          ? "We read the count from the public page. Yours is used only if we can't."
          : `${socialNetwork(editing)!.label} doesn't publish a count we can read, so it shows as added by you.`}
      </p>
      {formError && <p className="text-sm font-semibold text-danger sm:col-span-2">{formError}</p>}
      <div className="flex gap-2 sm:col-span-2">
        <Button type="submit" variant="brand" disabled={saving || !handle.trim()}>
          {saving && <Loader2 className="animate-spin" />} Save
        </Button>
        <Button type="button" variant="surface" onClick={() => setEditing(null)}>
          Cancel
        </Button>
      </div>
    </form>
  );

  return (
    <SectionCard
      title="Social accounts"
      action={
        data && data.total > 0 ? (
          <span className="text-sm text-content-muted">
            <strong className="font-semibold tabular-nums text-content" title={exact.format(data.total)}>
              {shortCount(data.total)}
            </strong>{" "}
            across {connected.length} {connected.length === 1 ? "network" : "networks"}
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
          {connected.length > 0 && (
            <ul className="flex flex-col divide-y divide-hairline">
              {connected.map((s) => {
                const net = socialNetwork(s.platform)!;
                const href = socialProfileUrl(s.platform, s.handle);
                if (editing === s.platform) return <li key={s.platform} className="py-3">{form}</li>;
                return (
                  <li key={s.platform} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
                    <NetworkMark network={s.platform} size={32} className="shrink-0" />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-content">{net.label}</p>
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
                      {counting === s.platform ? (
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
                          onClick={() => (net.counted ? void readCount(s.platform) : open(s.platform))}
                        >
                          {net.counted ? "Get count" : "Add count"}
                        </button>
                      )}
                    </div>
                    <div className="flex shrink-0">
                      {net.counted && s.followers != null && (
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
