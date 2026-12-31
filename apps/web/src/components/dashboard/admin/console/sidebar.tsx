"use client";

/**
 * The admin console's sidebar: search on top, sections split by hairlines,
 * pages this browser pinned above them, and one highlight that slides to the
 * page being read. Shrinks to icons on a wide screen, a drawer on a phone.
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname, useRouter } from "next/navigation";
import { ChevronDown, LifeBuoy, Pin, PinOff, Search, X } from "lucide-react";
import type { AdminAccess } from "@/lib/admin-access";
import { cn } from "@/lib/utils";
import { visibleAdminGroups, type NavGroup, type NavItem } from "./nav";

/** Section names this browser has folded. Every section starts open. */
const FOLDED_KEY = "influnet_admin_nav_folded";
/** Pages this browser keeps at the top. */
const PINS_KEY = "influnet_admin_nav_pins";

function readList(key: string): string[] {
  try {
    const stored = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(stored) ? stored : [];
  } catch {
    return []; // first visit, or storage blocked
  }
}

function writeList(key: string, value: string[]) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage blocked — it just won't be remembered */
  }
}

/** The overview matches only itself, or it would light up on every admin page. */
export function isActivePage(pathname: string, href: string) {
  return pathname === href || (href !== "/dashboard/admin" && pathname.startsWith(href + "/"));
}

const TIER_LABEL = { super: "Admin console", admin: "Admin console", staff: "Staff console" } as const;

function Panel({
  access,
  narrow,
  pending,
  onNavigate,
  onExpand,
  onClose,
}: {
  access: AdminAccess | null;
  narrow: boolean;
  pending: number;
  onNavigate?: () => void;
  onExpand?: () => void;
  onClose?: () => void;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const allGroups = visibleAdminGroups(access);
  const [folded, setFolded] = useState<string[]>([]);
  const [pins, setPins] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const focusOnExpand = useRef(false);
  const navRef = useRef<HTMLElement>(null);
  const [glide, setGlide] = useState<React.CSSProperties>({ opacity: 0 });

  useEffect(() => {
    setFolded(readList(FOLDED_KEY));
    setPins(readList(PINS_KEY));
  }, []);

  const q = query.trim().toLowerCase();
  const searching = !narrow && q !== "";

  // A pinned page moves to the top; it is not listed twice.
  const byHref = new Map(allGroups.flatMap((g) => g.items.map((i) => [i.href, i] as const)));
  const pinned = pins.map((href) => byHref.get(href)).filter((i): i is NavItem => !!i);
  const arranged: NavGroup[] = [
    ...(pinned.length ? [{ label: "Pinned", items: pinned }] : []),
    ...allGroups
      .map((g) => ({ ...g, items: g.items.filter((i) => !pins.includes(i.href)) }))
      .filter((g) => g.items.length > 0),
  ];
  // A section's own name finds everything in it.
  const groups = searching
    ? arranged
        .map((g) => ({
          ...g,
          items: g.label.toLowerCase().includes(q) ? g.items : g.items.filter((i) => i.label.toLowerCase().includes(q)),
        }))
        .filter((g) => g.items.length > 0)
    : arranged;

  // Slide the highlight to the current page.
  const layoutKey = `${pathname}|${narrow}|${folded.join()}|${pins.join()}|${q}|${allGroups.length}`;
  useLayoutEffect(() => {
    const nav = navRef.current;
    const el = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!nav || !el) return setGlide({ opacity: 0 });
    // Measured against the list itself: each link sits inside its own positioned row.
    const at = el.getBoundingClientRect();
    const box = nav.getBoundingClientRect();
    setGlide({ transform: `translateY(${at.top - box.top + nav.scrollTop}px)`, height: at.height, left: at.left - box.left, width: at.width });
  }, [layoutKey]);

  // On arrival, bring the current page into view; the list is longer than the screen.
  useEffect(() => {
    navRef.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest" });
  }, [allGroups.length]);

  // "/" or ⌘K jumps to the search box. The phone drawer has its own copy of
  // this list, so only the one on screen answers (offsetParent is null when hidden).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const slash = e.key === "/" && !e.metaKey && !e.ctrlKey && !e.altKey;
      const cmdK = e.key?.toLowerCase() === "k" && (e.metaKey || e.ctrlKey);
      if (!slash && !cmdK) return;
      if (slash && el && (["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName) || el.isContentEditable)) return;
      if (!inputRef.current?.offsetParent) return;
      e.preventDefault();
      inputRef.current.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (narrow || !focusOnExpand.current) return;
    focusOnExpand.current = false;
    inputRef.current?.focus();
  }, [narrow]);

  const toggleFold = (label: string) => {
    const next = folded.includes(label) ? folded.filter((l) => l !== label) : [...folded, label];
    setFolded(next);
    writeList(FOLDED_KEY, next);
  };

  const togglePin = (href: string) => {
    const next = pins.includes(href) ? pins.filter((p) => p !== href) : [...pins, href];
    setPins(next);
    writeList(PINS_KEY, next);
  };

  const onSearchKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      setQuery("");
      inputRef.current?.blur();
    }
    const first = groups[0]?.items[0];
    if (e.key === "Enter" && searching && first) {
      setQuery("");
      onNavigate?.();
      router.push(first.href);
    }
  };

  return (
    <>
      <div className="console-brand">
        <Link href="/dashboard/admin" onClick={onNavigate} className="console-brand__link">
          <Image src="/influet_logo.png" alt="" width={30} height={30} className="size-[30px] shrink-0" />
          {!narrow && (
            <span className="min-w-0">
              <b>influnet</b>
              <small>{access ? (access.title ?? TIER_LABEL[access.tier]) : "Console"}</small>
            </span>
          )}
        </Link>
        {onClose && (
          <button type="button" onClick={onClose} aria-label="Close menu" className="console-icon-btn">
            <X className="size-4" />
          </button>
        )}
      </div>

      {narrow ? (
        <button
          type="button"
          title="Search the menu"
          aria-label="Search the menu"
          onClick={() => {
            focusOnExpand.current = true;
            onExpand?.();
          }}
          className="console-search console-search--icon"
        >
          <Search className="size-4" />
        </button>
      ) : (
        <div className="console-search">
          <Search className="size-4 shrink-0" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onSearchKey}
            placeholder="Search the menu"
            aria-label="Search the menu"
          />
          {query ? (
            <button type="button" aria-label="Clear search" onClick={() => setQuery("")}>
              <X className="size-3.5" />
            </button>
          ) : (
            <kbd>⌘K</kbd>
          )}
        </div>
      )}

      <nav ref={navRef} className="console-nav" aria-label="Admin">
        <span className="console-nav__glide" style={glide} aria-hidden />
        {searching && groups.length === 0 && (
          <p className="px-3 py-6 text-center text-sm text-content-muted">Nothing matches “{query.trim()}”.</p>
        )}
        {groups.map((group) => {
          // A section containing the current page always shows, however it was left.
          const expanded =
            narrow || searching || group.items.some((i) => isActivePage(pathname, i.href)) || !folded.includes(group.label);
          return (
            <div key={group.label} className="console-nav__group">
              {!narrow && (
                <button type="button" className="console-nav__title" aria-expanded={expanded} onClick={() => toggleFold(group.label)}>
                  {group.label}
                  <ChevronDown className={cn("size-3 transition-transform", !expanded && "-rotate-90")} />
                </button>
              )}
              {expanded &&
                group.items.map((item) => {
                  const active = isActivePage(pathname, item.href);
                  const count = item.badge === "pending" ? pending : 0;
                  const Icon = item.icon;
                  const isPinned = pins.includes(item.href);
                  return (
                    <div key={item.href} className="console-nav__row">
                      <Link
                        href={item.href}
                        aria-current={active ? "page" : undefined}
                        title={narrow ? item.label : undefined}
                        aria-label={narrow ? item.label : undefined}
                        onClick={() => {
                          setQuery("");
                          onNavigate?.();
                        }}
                        className="console-nav__item"
                      >
                        <Icon />
                        {!narrow && <span className="min-w-0 flex-1 truncate">{item.label}</span>}
                        {count > 0 && <span className="console-nav__badge">{count > 99 ? "99+" : count}</span>}
                      </Link>
                      {!narrow && (
                        <button
                          type="button"
                          className="console-nav__pin"
                          onClick={() => togglePin(item.href)}
                          title={isPinned ? "Unpin" : "Pin to the top"}
                          aria-label={isPinned ? `Unpin ${item.label}` : `Pin ${item.label} to the top`}
                        >
                          {isPinned ? <PinOff className="size-3.5" /> : <Pin className="size-3.5" />}
                        </button>
                      )}
                    </div>
                  );
                })}
            </div>
          );
        })}
      </nav>

      <div className="console-foot">
        <Link href="/dashboard/support" onClick={onNavigate} title={narrow ? "Help & support" : undefined} className="console-nav__item">
          <LifeBuoy />
          {!narrow && <span>Help &amp; support</span>}
        </Link>
      </div>
    </>
  );
}

export function AdminSidebar({
  access,
  narrow,
  pending,
  onExpand,
  mobileOpen,
  onCloseMobile,
}: {
  access: AdminAccess | null;
  narrow: boolean;
  pending: number;
  onExpand: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}) {
  return (
    <>
      <aside className={cn("console-side", narrow && "console-side--narrow")}>
        <Panel access={access} narrow={narrow} pending={pending} onExpand={onExpand} />
      </aside>
      <div className={cn("fixed inset-0 z-50 md:hidden", !mobileOpen && "pointer-events-none")} inert={!mobileOpen}>
        <div
          className={cn("absolute inset-0 bg-black/40 transition-opacity duration-200", mobileOpen ? "opacity-100" : "opacity-0")}
          onClick={onCloseMobile}
        />
        <aside className={cn("console-drawer", mobileOpen && "console-drawer--open")}>
          <Panel access={access} narrow={false} pending={pending} onNavigate={onCloseMobile} onClose={onCloseMobile} />
        </aside>
      </div>
    </>
  );
}
