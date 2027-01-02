"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import { ChevronDown, Loader2, MapPin, Search, UserRoundSearch, X } from "lucide-react";
import {
  INVITE_TEXT,
  SOURCE_TEXT,
  addLookup,
  lookupHistoryKey,
  parseLookups,
  type LookupHistoryEntry,
} from "@influnet/core";
import { apiFetch } from "@/lib/api-client";
import { createClient } from "@/lib/supabase/client";
import { InviteCard, InvitedCreators } from "@/components/dashboard/invite-creator";
import { resolveLookup } from "@/lib/search-query";
import { Avatar } from "@/components/ui/avatar";
import { Button, ButtonLink } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input, InputGroup } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { VerifiedBadge } from "@/components/ui/verified-badge";
import EditorialProfile, {
  type EditorialProfileProps,
} from "@/components/public-profile/editorial/editorial-profile";
import type { UserRole } from "@/types";

/**
 * Reach a creator you already know.
 *
 * ── Why this is not a search box ──────────────────────────────────────────
 * Influnet deliberately does not publish a browsable roster of creators. This
 * resolves an Influnet username, an Instagram name its owner has proven, or a
 * link to either, to that creator, and finds nobody for everything else. There are no
 * suggestions, no partial matches and no results-as-you-type, and all three
 * omissions are the feature rather than an unfinished state.
 *
 * That shape is why the lookup runs on SUBMIT rather than on keystroke. A box
 * that answers while you type teaches people to explore it, which is a
 * directory by another name; one that answers when you ask teaches them to
 * arrive with a username, which is the intended flow.
 *
 * `resolveLookup` is the same resolver the API uses, called here only
 * to explain a bad input BEFORE spending a request on it — the server resolves
 * independently and is the one that decides.
 *
 * ── The card and the profile below it ─────────────────────────────────────
 * A hit loads the creator's public profile payload (/api/creators/<username>,
 * the same view model as their public page) ONCE. The card is a summary of
 * it, and "View profile" renders the full profile inline beneath the card —
 * on this page, not in an overlay — from that same payload. Loading it counts
 * as a profile view for the creator, which is what a brand looking a creator
 * up by name is.
 */
type Result = {
  user_id: string;
  username: string;
  headline: string | null;
  verified_badge?: boolean;
  instagram_handle?: string | null;
  matched_by?: "username" | "instagram";
  profile: { name: string; location: string | null };
};

/** What /api/creators/[username] returns — the props the profile needs. */
type CreatorPayload = Pick<
  EditorialProfileProps,
  "data" | "layout" | "isOwner" | "isPro" | "ctaHref" | "ctaLabel" | "collaborationStats" | "levelUp"
>;

type Outcome =
  | { kind: "idle" }
  | { kind: "searching" }
  | { kind: "found"; creator: Result; other: Result | null }
  | { kind: "missing"; term: string; invite: string | null }
  | { kind: "not_ready" }
  | { kind: "unparseable" }
  | { kind: "error" };

type ProfileState =
  | { status: "loading" }
  | { status: "error" }
  | ({ status: "ready" } & CreatorPayload);

const AVAILABILITY = {
  open: { label: "Open to work", variant: "success" },
  limited: { label: "Limited availability", variant: "warning" },
  paused: { label: "Not taking work", variant: "neutral" },
} as const;

export default function FindCreatorPage() {
  const [role, setRole] = useState<UserRole | null>(null);
  const [roleLoading, setRoleLoading] = useState(true);
  const [term, setTerm] = useState("");
  const [outcome, setOutcome] = useState<Outcome>({ kind: "idle" });
  const [profile, setProfile] = useState<ProfileState>({ status: "loading" });
  const [showProfile, setShowProfile] = useState(false);
  const [accountId, setAccountId] = useState<string | null>(null);
  const [recent, setRecent] = useState<LookupHistoryEntry[]>([]);
  const profileRef = useRef<HTMLElement>(null);

  useEffect(() => {
    void (async () => {
      const supabase = createClient();
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session) {
        setRoleLoading(false);
        return;
      }
      setAccountId(session.user.id);
      setRecent(readRecent(session.user.id));
      // `role` is one of the few columns `authenticated` holds a grant on —
      // naming any other here would fail the whole statement with 42501.
      const { data } = await supabase
        .from("profiles")
        .select("role")
        .eq("id", session.user.id)
        .single();
      setRole(((data as { role: UserRole } | null)?.role) ?? null);
      setRoleLoading(false);
    })();
  }, []);

  /** Kept in this browser, one list per account. */
  const changeRecent = useCallback(
    (next: (list: LookupHistoryEntry[]) => LookupHistoryEntry[]) => {
      if (!accountId) return;
      const list = next(readRecent(accountId));
      setRecent(list);
      try {
        localStorage.setItem(lookupHistoryKey(accountId), JSON.stringify(list));
      } catch {
        // Storage is off or full: still shown until the page closes.
      }
    },
    [accountId],
  );

  const found = outcome.kind === "found" ? outcome.creator : null;

  useEffect(() => {
    if (!found) return;
    const { user_id: userId, username } = found;
    let cancelled = false;
    setProfile({ status: "loading" });
    void (async () => {
      const res = await apiFetch<CreatorPayload>(
        `/api/creators/${encodeURIComponent(username)}`,
      );
      if (cancelled) return;
      setProfile(res.ok && res.data ? { status: "ready", ...res.data } : { status: "error" });
      const loaded = res.ok ? res.data?.data : null;
      if (loaded) {
        changeRecent((list) =>
          addLookup(list, {
            userId,
            username,
            name: loaded.name,
            avatarUrl: loaded.avatarUrl,
            verified: loaded.isVerified,
          }),
        );
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [found, changeRecent]);

  // Bring the profile into view when it opens — it renders below the fold.
  useEffect(() => {
    if (showProfile) profileRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [showProfile]);

  async function lookup(query: string) {
    setShowProfile(false);
    if (!resolveLookup(query)) {
      setOutcome({ kind: "unparseable" });
      return;
    }
    setOutcome({ kind: "searching" });
    const res = await apiFetch<{ results: Result[]; invite?: { handle: string } | null; not_ready?: boolean }>(
      `/api/discover?q=${encodeURIComponent(query)}`,
    );
    if (!res.ok) {
      setOutcome({ kind: "error" });
      return;
    }
    const [creator, other] = res.data?.results ?? [];
    setOutcome(
      creator
        ? { kind: "found", creator, other: other ?? null }
        : res.data?.not_ready ? { kind: "not_ready" } : { kind: "missing", term: query, invite: res.data?.invite?.handle ?? null },
    );
  }

  function openRecent(username: string) {
    setTerm(username);
    // As a link, so it can only mean this Influnet username.
    void lookup(`influnet.io/${username}`);
  }

  if (roleLoading) return null;

  if (role !== "business_owner") {
    return (
      <div className="space-y-5">
        <PageHeader title="Find creator" icon={<UserRoundSearch className="size-5" />} />
        <EmptyState
          title="For business accounts"
          description="Looking a creator up is something brands do. Your account collaborates through requests and projects instead."
        />
      </div>
    );
  }

  return (
    <div className="space-y-8 pb-10">
      <div className="mx-auto w-full max-w-2xl space-y-5 px-4 pt-6 sm:px-6">
        <div className="text-center">
          <Image src="/campaigns/find-creator.webp" alt="" width={136} height={136} className="mx-auto mb-3" priority />
          <h1 className="text-[1.375rem] font-semibold tracking-[-0.02em] text-content sm:text-2xl">
            Find creator
          </h1>
          <p className="mt-1 text-sm text-content-soft">
            Type a creator&rsquo;s Instagram name, Influnet username or link exactly. Not here yet? You can
            invite them.
          </p>
        </div>

        <Card className="p-4 sm:p-5">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void lookup(term.trim());
            }}
            className="flex flex-col gap-3 sm:flex-row">
            <InputGroup icon={<Search className="size-4" />} className="flex-1">
              <Input
                value={term}
                onChange={(e) => {
                  setTerm(e.target.value);
                  if (outcome.kind !== "idle") setOutcome({ kind: "idle" });
                  setShowProfile(false);
                }}
                placeholder="Username, Instagram name or link"
                maxLength={100}
                disabled={outcome.kind === "searching"}
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                aria-label="Creator username, Instagram name or profile link"
                className="h-11"
              />
            </InputGroup>
            <Button
              type="submit"
              size="xl"
              className="h-11"
              disabled={!term.trim() || outcome.kind === "searching"}
            >
              {outcome.kind === "searching" ? "Searching…" : "Search"}
            </Button>
          </form>

          <ul className="mt-4 grid gap-3 border-t border-hairline pt-4 text-xs text-content-muted sm:grid-cols-2">
            <li className="flex items-center gap-2.5">
              <Image src="/instagram-logo.png" alt="" width={24} height={24} className="size-6 object-contain" />
              <span>
                <b className="block font-medium text-content">Instagram name or link</b>
                @priya.travels
              </span>
            </li>
            <li className="flex items-center gap-2.5">
              <Image src="/influet_logo.png" alt="" width={24} height={24} className="size-6 object-contain" />
              <span>
                <b className="block font-medium text-content">Influnet username or link</b>
                influnet.io/priyatravels
              </span>
            </li>
          </ul>
        </Card>

        {outcome.kind === "idle" && recent.length > 0 && (
          <Recent
            list={recent}
            onOpen={openRecent}
            onRemove={(id) => changeRecent((list) => list.filter((e) => e.userId !== id))}
            onClear={() => changeRecent(() => [])}
          />
        )}

        {outcome.kind === "unparseable" && (
          <Notice>
            That is not a username, an Instagram name or a profile link. Try{" "}
            <span className="font-medium text-content">theirusername</span> or{" "}
            <span className="font-medium text-content">influnet.io/theirusername</span>.
          </Notice>
        )}

        {outcome.kind === "idle" && <InvitedCreators />}

        {outcome.kind === "missing" && outcome.invite && <InviteCard key={outcome.invite} handle={outcome.invite} />}

        {outcome.kind === "not_ready" && <Notice>{SOURCE_TEXT.notReady}</Notice>}

        {outcome.kind === "missing" && !outcome.invite && (
          <Notice>
            No creator matches{" "}
            <span className="font-medium text-content">{outcome.term}</span> exactly.{" "}
            {INVITE_TEXT.noName}
          </Notice>
        )}

        {outcome.kind === "error" && (
          <Notice>We could not complete that lookup. Try again in a moment.</Notice>
        )}

        {outcome.kind === "found" && (
          <CreatorCard
            creator={outcome.creator}
            profile={profile}
            showProfile={showProfile}
            onToggleProfile={() => setShowProfile((v) => !v)}
          />
        )}

        {outcome.kind === "found" && outcome.other && (
          <Notice>
            Also on Influnet: <b className="font-medium text-content">{outcome.other.profile.name}</b>,
            whose Instagram is @{outcome.other.instagram_handle?.replace(/^@/, "")}.{" "}
            <button
              type="button"
              className="font-medium text-brand hover:underline"
              onClick={() => openRecent(outcome.other!.username)}
            >
              Show them instead
            </button>
          </Notice>
        )}
      </div>

      {outcome.kind === "found" && showProfile && (
        <section
          ref={profileRef}
          aria-label={`${outcome.creator.profile.name}'s public profile`}
          className="w-full scroll-mt-24 overflow-hidden rounded-2xl border border-hairline bg-surface-card"
        >
          <div className="flex items-center justify-between gap-3 border-b border-hairline px-4 py-3 sm:px-5">
            <p className="min-w-0 truncate text-sm text-content-soft">
              Public profile ·{" "}
              <span className="font-medium text-content">@{outcome.creator.username}</span>
            </p>
            <Button variant="ghost" size="sm" onClick={() => setShowProfile(false)}>
              Hide
            </Button>
          </div>

          {profile.status === "loading" && (
            <div className="flex h-64 items-center justify-center">
              <Loader2 className="size-6 animate-spin text-content-muted" />
            </div>
          )}
          {profile.status === "error" && (
            <p className="px-5 py-16 text-center text-sm text-content-muted">
              Couldn&rsquo;t load this profile. It may no longer exist.
            </p>
          )}
          {profile.status === "ready" && (
            <EditorialProfile
              data={profile.data}
              layout={profile.layout}
              isOwner={profile.isOwner}
              isPro={profile.isPro}
              ctaHref={profile.ctaHref}
              ctaLabel={profile.ctaLabel}
              collaborationStats={profile.collaborationStats}
              levelUp={profile.levelUp}
              inline
            />
          )}
        </section>
      )}
    </div>
  );
}

function readRecent(accountId: string): LookupHistoryEntry[] {
  try {
    return parseLookups(localStorage.getItem(lookupHistoryKey(accountId)));
  } catch {
    return [];
  }
}

function Recent({
  list,
  onOpen,
  onRemove,
  onClear,
}: {
  list: LookupHistoryEntry[];
  onOpen: (username: string) => void;
  onRemove: (userId: string) => void;
  onClear: () => void;
}) {
  return (
    <section aria-label="Recent searches">
      <div className="mb-2 flex items-center justify-between px-1">
        <h2 className="text-sm font-semibold text-content">Recent searches</h2>
        <button type="button" onClick={onClear} className="text-xs font-medium text-brand hover:underline">
          Clear all
        </button>
      </div>
      <Card className="divide-y divide-hairline overflow-hidden p-0">
        {list.map((e) => (
          <div key={e.userId} className="flex items-center">
            <button
              type="button"
              onClick={() => onOpen(e.username)}
              className="flex min-w-0 flex-1 items-center gap-3 px-4 py-3 text-left hover:bg-surface-muted"
            >
              <Avatar name={e.name} src={e.avatarUrl} />
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5">
                  <span className="truncate text-sm font-medium text-content">{e.name}</span>
                  {e.verified && <VerifiedBadge status="verified" />}
                </span>
                <span className="block truncate text-xs text-content-muted">@{e.username}</span>
              </span>
            </button>
            <button
              type="button"
              onClick={() => onRemove(e.userId)}
              aria-label={`Remove ${e.name} from recent searches`}
              className="flex size-11 shrink-0 items-center justify-center text-content-muted hover:text-content"
            >
              <X className="size-4" />
            </button>
          </div>
        ))}
      </Card>
    </section>
  );
}

function Notice({ children }: { children: React.ReactNode }) {
  return (
    <Card className="p-5 text-center">
      <p className="text-sm text-content-soft">{children}</p>
    </Card>
  );
}

/**
 * The summary a brand decides on before opening the full profile. Name,
 * handle and location come from the lookup itself, so the card is useful the
 * moment the lookup answers; photo, niches, stats and availability fill in
 * from the profile payload as it arrives.
 */
function CreatorCard({
  creator,
  profile,
  showProfile,
  onToggleProfile,
}: {
  creator: Result;
  profile: ProfileState;
  showProfile: boolean;
  onToggleProfile: () => void;
}) {
  const data = profile.status === "ready" ? profile.data : null;
  const name = data?.name ?? creator.profile.name;
  const location = data?.location ?? creator.profile.location;
  const tagline = data?.tagline || creator.headline;
  const verified = data?.isVerified ?? creator.verified_badge ?? false;
  const availability = data?.availability ? AVAILABILITY[data.availability] : null;
  // A zero reads as a verdict on the creator, not as "not connected yet".
  const stats = (data?.heroStats ?? [])
    .filter((s) => s.value && !/^[0₹\s.,]+$/.test(s.value))
    .slice(0, 3);
  const niches = (data?.niches ?? []).slice(0, 4);

  // The profile payload already decided the right next step for THIS brand —
  // a pending request or an existing project changes it — so use its answer.
  const ctaHref =
    profile.status === "ready" ? profile.ctaHref : `/dashboard/requests/new?to=${creator.user_id}`;
  const ctaLabel =
    profile.status === "ready"
      ? profile.ctaLabel === "Work with me"
        ? "Send a request"
        : profile.ctaLabel
      : "Send a request";

  return (
    <Card className="overflow-hidden p-0">
      <div className="h-16 bg-gradient-to-r from-brand-soft via-surface-muted to-surface-muted sm:h-20" />
      <div className="-mt-10 flex flex-col items-center px-5 pb-6 text-center sm:-mt-12">
        <div className="rounded-full bg-surface-card p-1">
          <Avatar
            name={name}
            src={data?.avatarUrl}
            size="xl"
            className="size-20 text-2xl sm:size-24"
          />
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
          <h2 className="text-lg font-semibold tracking-[-0.01em] text-content">{name}</h2>
          {verified && <VerifiedBadge status="verified" pro={profile.status === "ready" && !!profile.isPro} />}
        </div>

        <p className="mt-0.5 flex flex-wrap items-center justify-center gap-x-2 text-sm text-content-muted">
          <span>@{creator.username}</span>
          {creator.matched_by === "instagram" && (
            <span>{creator.instagram_handle?.replace(/^@/, "")} on Instagram</span>
          )}
          {location && (
            <span className="inline-flex items-center gap-1">
              <MapPin className="size-3.5" aria-hidden />
              {location}
            </span>
          )}
        </p>

        {tagline && (
          <p className="mt-3 line-clamp-2 max-w-md text-sm text-content-soft">{tagline}</p>
        )}

        {(niches.length > 0 || availability) && (
          <div className="mt-3 flex flex-wrap justify-center gap-1.5">
            {availability && <Badge variant={availability.variant}>{availability.label}</Badge>}
            {niches.map((n) => (
              <Badge key={n} variant="outline">
                {n}
              </Badge>
            ))}
          </div>
        )}

        {profile.status === "loading" && (
          <div className="mt-5 grid w-full max-w-sm grid-cols-3 gap-2">
            <Skeleton className="h-14" />
            <Skeleton className="h-14" />
            <Skeleton className="h-14" />
          </div>
        )}
        {stats.length > 0 && (
          <dl
            className="mt-5 grid w-full max-w-sm gap-2"
            style={{ gridTemplateColumns: `repeat(${stats.length}, minmax(0, 1fr))` }}
          >
            {stats.map((s) => (
              <div key={s.label} className="rounded-xl bg-surface-muted px-2 py-2.5">
                <dd className="text-base font-semibold text-content">{s.value}</dd>
                <dt className="truncate text-[0.6875rem] text-content-muted">{s.label}</dt>
              </div>
            ))}
          </dl>
        )}

        <div className="mt-6 flex w-full max-w-sm flex-col gap-2 sm:flex-row">
          <Button size="xl" className="flex-1" onClick={onToggleProfile} aria-expanded={showProfile}>
            {showProfile ? "Hide profile" : "View profile"}
            <ChevronDown
              className={`size-4 transition-transform ${showProfile ? "rotate-180" : ""}`}
            />
          </Button>
          <ButtonLink href={ctaHref} variant="outline" size="xl" className="flex-1">
            {ctaLabel}
          </ButtonLink>
        </div>
      </div>
    </Card>
  );
}
