"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname, useRouter } from "next/navigation";
import {
  Home,
  Send,
  FolderKanban,
  Users,
  Settings,
  Shield,
  BadgeCheck,
  Building2,
  PanelLeftClose,
  PanelLeft,
  X,
  History,
  LayoutDashboard,
  UserRound,
  Ticket,
  ListChecks,
  Mail,
  BarChart3,
  Inbox,
  MessageSquareHeart,
  ShieldAlert,
  LifeBuoy,
  Activity,
  HeartPulse,
  ClipboardList,
  Gauge,
  CreditCard,
  Sparkles,
  Rocket,
  Trophy,
  type LucideIcon,
  PlugZap,
  Terminal,
  Bug,
  LineChart,
  CalendarDays,
  UserPlus,
  UserMinus,
  Smartphone,
  Store,
  Heart,
  Radar,
  Crown,
  Megaphone,
  ContactRound,
  FileSpreadsheet,
  MessageSquareLock,
  ChevronDown,
  Search,
  UsersRound,
  Phone,
  BadgeIndianRupee,
  HandCoins,
  KeyRound,
  MessageSquareMore,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import type { UserRole } from "@/types";
import { canOpenPage, type AdminAccess } from "@/lib/admin-access";
import { useEntitlements } from "@/lib/hooks/use-entitlements";

const SECTION_ROOTS = new Set(["/dashboard", "/dashboard/admin"]);

interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
  badge?: "unread" | "pending";
}

/**
 * The admin console outgrew a flat list at ~10 entries and now has ~30, so it
 * is grouped the way the client's other consoles are. A group with no items for
 * this admin tier simply does not render.
 */
interface NavGroup {
  label: string;
  items: NavItem[];
}

const CREATOR_NAV: NavItem[] = [
  { label: "Home", href: "/dashboard/home", icon: Home },
  { label: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
  { label: "Public profile", href: "/dashboard/profile", icon: UserRound },
  { label: "Projects", href: "/dashboard/projects", icon: FolderKanban },
  { label: "Campaigns", href: "/dashboard/campaigns", icon: Sparkles },
  { label: "Connections", href: "/dashboard/connections", icon: Users },
  { label: "My activity", href: "/dashboard/activity", icon: History },
];

const BUSINESS_NAV: NavItem[] = [
  { label: "Home", href: "/dashboard/home", icon: Home },
  { label: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
  // Businesses only. A creator has no reason to look creators up, and the
  // platform deliberately offers no roster to browse — see the page itself.
  { label: "Find creator", href: "/dashboard/find-creator", icon: Search },
  { label: "Public profile", href: "/dashboard/profile", icon: UserRound },
  { label: "Projects", href: "/dashboard/projects", icon: FolderKanban },
  { label: "Campaigns", href: "/dashboard/campaigns", icon: Sparkles },
  { label: "Connections", href: "/dashboard/connections", icon: Users },
  { label: "My activity", href: "/dashboard/activity", icon: History },
];

/** Business / Client Admin: strictly non-technical platform operations */
const ADMIN_GROUPS: NavGroup[] = [
  {
    label: "Influnet dashboard",
    items: [
      { label: "Overview", href: "/dashboard/admin", icon: Shield },
      { label: "Call tracking", href: "/dashboard/admin/calls", icon: Phone },
      { label: "Spent on ads", href: "/dashboard/admin/ads", icon: BadgeIndianRupee },
      { label: "Daily metrics", href: "/dashboard/admin/metrics", icon: CalendarDays },
      { label: "Manual payments", href: "/dashboard/admin/manual-payments", icon: HandCoins },
      { label: "Payment history", href: "/dashboard/admin/payments", icon: CreditCard },
      { label: "Premium subscribers", href: "/dashboard/admin/subscribers", icon: Crown },
      // Broadcasts (below, under Engagement) with the pop-up composer already open.
      { label: "In-app pop-up", href: "/dashboard/admin/broadcasts?compose=popup", icon: MessageSquareMore },
    ],
  },
  {
    label: "Workspace",
    items: [
      { label: "Founder dashboard", href: "/dashboard/admin/founder", icon: LineChart },
      { label: "Live activity", href: "/dashboard/admin/activity", icon: Activity },
      { label: "Analytics", href: "/dashboard/admin/analytics", icon: BarChart3 },
      { label: "Product analytics", href: "/dashboard/admin/product", icon: Activity },
      { label: "Customer tracking", href: "/dashboard/admin/customers", icon: Users },
      { label: "Incomplete signups", href: "/dashboard/admin/incomplete", icon: UserPlus },
      { label: "Deleted users", href: "/dashboard/admin/deleted", icon: UserMinus },
      { label: "App activity", href: "/dashboard/admin/app", icon: Smartphone },
    ],
  },
  {
    label: "Marketplace",
    items: [
      { label: "Campaigns", href: "/dashboard/admin/campaigns", icon: Sparkles },
      { label: "Projects", href: "/dashboard/admin/projects", icon: FolderKanban },
      { label: "Requests", href: "/dashboard/admin/collabs", icon: Send },
      { label: "Marketplace analytics", href: "/dashboard/admin/marketplace", icon: Store },
      { label: "Engagement", href: "/dashboard/admin/engagement", icon: Heart },
      { label: "Match system", href: "/dashboard/admin/search", icon: Radar },
    ],
  },
  {
    label: "Engagement",
    items: [
      { label: "Broadcasts", href: "/dashboard/admin/broadcasts", icon: Megaphone },
      { label: "Leads", href: "/dashboard/admin/leads", icon: ContactRound },
      { label: "Early access", href: "/dashboard/admin/early-access", icon: Sparkles },
      { label: "Level Up", href: "/dashboard/admin/level-up", icon: Trophy },
      { label: "First collab & nudges", href: "/dashboard/admin/first-collab", icon: Rocket },
      { label: "Event registrations", href: "/dashboard/admin/event-registrations", icon: Ticket },
      { label: "Event survey", href: "/dashboard/admin/event-survey", icon: ListChecks },
    ],
  },
  {
    label: "People & support",
    items: [
      { label: "Approvals", href: "/dashboard/admin/approvals", icon: BadgeCheck, badge: "pending" },
      { label: "Users", href: "/dashboard/admin/users", icon: Users },
      { label: "Login access", href: "/dashboard/admin/access", icon: KeyRound },
      { label: "Support", href: "/dashboard/admin/support", icon: Inbox },
      { label: "Reports", href: "/dashboard/admin/reports", icon: ShieldAlert },
      { label: "Feedback", href: "/dashboard/admin/feedback", icon: MessageSquareHeart },
    ],
  },
  {
    label: "Reports & logs",
    items: [
      { label: "Report builder", href: "/dashboard/admin/report-builder", icon: FileSpreadsheet },
      { label: "Error log", href: "/dashboard/admin/errors", icon: Bug },
      { label: "OTP logs", href: "/dashboard/admin/otp", icon: MessageSquareLock },
    ],
  },
];

/** Who can open the console, and with what. Shown to anyone holding Team. */
const TEAM_GROUP: NavGroup = {
  label: "Team",
  items: [
    { label: "Team & roles", href: "/dashboard/admin/team", icon: UsersRound },
    { label: "Audit log", href: "/dashboard/admin/audit", icon: History },
  ],
};

/**
 * The groups this admin may open. A super admin sees everything; an admin or
 * staff member sees only the sections it was granted (migration 176), and a
 * group left empty is dropped. Until the access has loaded nothing is drawn,
 * so a restricted member never sees a flash of sections it cannot open.
 */
function visibleAdminGroups(access: AdminAccess | null): NavGroup[] {
  if (!access) return [];
  if (access.tier === "super") return [...ADMIN_GROUPS, TEAM_GROUP, ...DEV_GROUPS];
  return [...ADMIN_GROUPS, TEAM_GROUP]
    .map((g) => ({ ...g, items: g.items.filter((i) => canOpenPage(access, i.href.split("?")[0])) }))
    .filter((g) => g.items.length > 0);
}

/** Developer-only groups, appended for a super admin. */
const DEV_GROUPS: NavGroup[] = [
  {
    label: "System",
    items: [
      { label: "System health", href: "/dashboard/admin/health", icon: HeartPulse },
      { label: "Vendors", href: "/dashboard/admin/vendors", icon: PlugZap },
      { label: "Observability", href: "/dashboard/admin/observability", icon: Bug },
      { label: "Rate limits", href: "/dashboard/admin/rate-limits", icon: Gauge },
      { label: "Email", href: "/dashboard/admin/emails", icon: Mail },
      { label: "Issues & fixes", href: "/dashboard/admin/issues", icon: ClipboardList },
    ],
  },
];

const ROLE_META: Record<
  UserRole,
  { label: string; short: string; nav: NavItem[]; icon: LucideIcon }
> = {
  influencer: { label: "Creator", short: "C", nav: CREATOR_NAV, icon: Users },
  business_owner: { label: "Business", short: "B", nav: BUSINESS_NAV, icon: Building2 },
  admin: { label: "Admin", short: "A", nav: [], icon: Shield },
};

function NavList({
  items,
  collapsed,
  unreadMessages,
  pendingRequests,
  onNavigate,
}: {
  items: NavItem[];
  collapsed: boolean;
  unreadMessages: number;
  pendingRequests: number;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  return (
    <nav className="flex flex-1 flex-col gap-1 overflow-y-auto px-3 py-3">
      {items.map((item) => {
        // Section roots (/dashboard, /dashboard/admin) match only exactly —
        // as prefixes they lit up alongside every page beneath them.
        const active =
          pathname === item.href ||
          (!SECTION_ROOTS.has(item.href) && pathname.startsWith(item.href + "/"));
        const count =
          item.badge === "unread"
            ? unreadMessages
            : item.badge === "pending"
              ? pendingRequests
              : 0;
        const Icon = item.icon;
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={onNavigate}
            title={collapsed ? item.label : undefined}
            className={cn(
              "group relative flex items-center gap-3 rounded-lg px-2.5 py-2 text-sm font-medium transition-colors",
              collapsed && "justify-center px-0",
              // Same treatment for both roles — the surface stays white/near-white
              // and only the accent (brand-soft / brand-strong) carries the role
              // color, which the theme-creator / theme-brand class on the shell
              // already re-tints per role. The rail used to fill solid purple for
              // a creator and only tint for a business; that inconsistency is
              // what made the creator sidebar read as "everything is the same
              // color" instead of "here is where I am".
              active
                ? "bg-surface-subtle font-semibold text-content [&>svg]:text-brand"
                : "text-content-soft hover:bg-surface-muted hover:text-content",
            )}
          >
            <Icon className="size-[1.15rem] shrink-0" />
            {!collapsed && <span className="flex-1">{item.label}</span>}
            {count > 0 &&
              (collapsed ? (
                <span className="absolute right-1.5 top-1.5 size-2 rounded-full bg-brand ring-2 ring-surface-card" />
              ) : (
                <span className="min-w-5 rounded-md bg-brand px-1.5 py-px text-center text-[0.6875rem] font-medium text-white tabular-nums">
                  {count > 99 ? "99+" : count}
                </span>
              ))}
          </Link>
        );
      })}
    </nav>
  );
}

/** Section names this browser has folded. Every section starts open. */
const FOLDED_KEY = "influnet_admin_nav_folded";

function readFolded(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const stored = JSON.parse(localStorage.getItem(FOLDED_KEY) ?? "[]");
    return Array.isArray(stored) ? stored : [];
  } catch {
    return []; // first visit, or storage blocked
  }
}

/** The admin console's grouped navigation: a search box over folding sections. */
function GroupedNavList({
  groups: allGroups,
  collapsed,
  pendingRequests,
  onNavigate,
  onExpand,
}: {
  groups: NavGroup[];
  collapsed: boolean;
  pendingRequests: number;
  onNavigate?: () => void;
  /** Opens a collapsed rail, so its search icon can lead to the search box. */
  onExpand?: () => void;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [folded, setFolded] = useState<string[]>(readFolded);
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const focusOnExpand = useRef(false);

  const q = query.trim().toLowerCase();
  const searching = !collapsed && q !== "";
  // A section's own name finds everything in it.
  const groups = searching
    ? allGroups
        .map((g) => ({
          ...g,
          items: g.label.toLowerCase().includes(q)
            ? g.items
            : g.items.filter((i) => i.label.toLowerCase().includes(q)),
        }))
        .filter((g) => g.items.length > 0)
    : allGroups;

  // "/" jumps to the search box. The phone drawer has its own copy of this
  // list, so only the one on screen answers (offsetParent is null when hidden).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return;
      if (el && (["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName) || el.isContentEditable)) return;
      if (!inputRef.current?.offsetParent) return;
      e.preventDefault();
      inputRef.current.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (collapsed || !focusOnExpand.current) return;
    focusOnExpand.current = false;
    inputRef.current?.focus();
  }, [collapsed]);

  const toggle = (label: string) => {
    const next = folded.includes(label) ? folded.filter((l) => l !== label) : [...folded, label];
    setFolded(next);
    try {
      localStorage.setItem(FOLDED_KEY, JSON.stringify(next));
    } catch {
      /* storage blocked — folding just won't be remembered */
    }
  };

  const onSearchKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") setQuery("");
    const first = groups[0]?.items[0];
    if (e.key === "Enter" && searching && first) {
      setQuery("");
      onNavigate?.();
      router.push(first.href);
    }
  };

  return (
    <>
    <div className="px-3 pt-3">
      {collapsed ? (
        <button
          type="button"
          title="Search the menu"
          aria-label="Search the menu"
          onClick={() => {
            focusOnExpand.current = true;
            onExpand?.();
          }}
          className="flex w-full justify-center rounded-lg py-2 text-content-soft transition-colors hover:bg-surface-muted hover:text-content"
        >
          <Search className="size-[1.15rem]" />
        </button>
      ) : (
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-content-muted" />
          <Input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onSearchKey}
            placeholder="Search the menu"
            aria-label="Search the menu"
            className="h-9 pl-9 pr-8 text-sm"
          />
          {query && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => {
                setQuery("");
                inputRef.current?.focus();
              }}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded text-content-muted hover:text-content"
            >
              <X className="size-4" />
            </button>
          )}
        </div>
      )}
    </div>
    <nav className="flex flex-1 flex-col gap-1 overflow-y-auto px-3 py-3">
      {searching && groups.length === 0 && (
        <p className="px-3 py-6 text-center text-sm text-content-muted">Nothing matches “{query.trim()}”.</p>
      )}
      {groups.map((group) => {
        // A section containing the current page always shows, however it was left.
        const hasActive = group.items.some(
          (i) => pathname === i.href || (!SECTION_ROOTS.has(i.href) && pathname.startsWith(i.href + "/")),
        );
        const expanded = collapsed || searching || hasActive || !folded.includes(group.label);
        return (
          <div key={group.label} className="flex flex-col">
            {!collapsed && (
              <button
                onClick={() => toggle(group.label)}
                className="flex items-center justify-between gap-2 rounded-lg px-3 py-1.5 text-[0.625rem] font-bold uppercase tracking-[0.1em] text-content-muted transition-colors hover:text-content"
              >
                {group.label}
                <ChevronDown className={cn("size-3 transition-transform", expanded ? "" : "-rotate-90")} />
              </button>
            )}
            {expanded &&
              group.items.map((item) => {
                const active =
                  pathname === item.href ||
                  (!SECTION_ROOTS.has(item.href) && pathname.startsWith(item.href + "/"));
                const count = item.badge === "pending" ? pendingRequests : 0;
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => {
                      setQuery("");
                      onNavigate?.();
                    }}
                    title={collapsed ? item.label : undefined}
                    className={cn(
                      "group relative flex items-center gap-3 rounded-lg px-2.5 py-1.5 text-sm font-medium transition-colors",
                      collapsed && "justify-center px-0",
                      active
                        ? "bg-surface-subtle font-semibold text-content [&>svg]:text-brand"
                        : "text-content-soft hover:bg-surface-muted hover:text-content",
                    )}
                  >
                    <Icon className="size-[1.15rem] shrink-0" />
                    {!collapsed && <span className="flex-1 truncate">{item.label}</span>}
                    {count > 0 &&
                      (collapsed ? (
                        <span className="absolute right-1.5 top-1.5 size-2 rounded-full bg-brand ring-2 ring-surface-card" />
                      ) : (
                        <span className="min-w-5 rounded-md bg-brand px-1.5 py-px text-center text-[0.6875rem] font-medium text-white tabular-nums">
                          {count > 99 ? "99+" : count}
                        </span>
                      ))}
                  </Link>
                );
              })}
          </div>
        );
      })}
    </nav>
    </>
  );
}

function Brand({ collapsed }: { collapsed: boolean }) {
  return (
    <Link href="/" className="flex items-center gap-2.5">
      <Image src="/influet_logo.png" alt="" width={28} height={28} className="size-7 shrink-0" />
      {!collapsed && (
        <span className="text-lg font-bold tracking-tight text-content">influnet</span>
      )}
    </Link>
  );
}

function RolePill({
  role,
  adminTier,
  collapsed,
}: {
  role: UserRole;
  adminTier?: AdminAccess["tier"] | null;
  collapsed: boolean;
}) {
  const meta = ROLE_META[role];
  const Icon = role === "admin" && adminTier === "super" ? Terminal : meta.icon;
  const label =
    role === "admin"
      ? adminTier === "super"
        ? "Developer workspace"
        : adminTier === "staff"
          ? "Staff workspace"
          : "Admin workspace"
      : `${meta.label} workspace`;

  return (
    <div className="px-3 pt-3">
      {/* A label, not a badge: which workspace you are in is context, so it
          sits muted, and only the icon carries the role accent. */}
      <div
        className={cn(
          "flex items-center gap-2 px-2.5 py-1 text-content-muted",
          collapsed && "justify-center px-0",
        )}
      >
        <Icon className="size-3.5 shrink-0 text-brand" />
        {!collapsed && (
          <span className="text-[0.6875rem] font-medium uppercase tracking-[0.06em]">
            {label}
          </span>
        )}
      </div>
    </div>
  );
}

interface SidebarProps {
  role: UserRole;
  /** The admin's team access; null until loaded, or for a non-admin. */
  adminAccess?: AdminAccess | null;
  unreadMessages?: number;
  pendingRequests?: number;
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export default function DashboardSidebar({
  role,
  adminAccess = null,
  unreadMessages = 0,
  pendingRequests = 0,
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const meta = ROLE_META[role] ?? ROLE_META.influencer;
  const navItems = meta.nav;
  const adminGroups = visibleAdminGroups(adminAccess);

  return (
    <>
      {/* Desktop rail */}
      {/* One surface for every role: a full-color fill for the creator sidebar
          used to make its OWN active/hover states invisible (everything was
          already purple), where the business sidebar's white rail let its pink
          accents actually mean something. Both roles get that now — the role
          color still shows up, just as an accent rather than a wash. */}
      <aside
        className={cn(
          "sticky top-0 hidden h-screen shrink-0 flex-col border-r border-hairline bg-surface-card transition-[width] duration-200 md:flex",
          collapsed ? "w-[4.5rem]" : "w-60",
        )}
      >
        <div
          className={cn(
            "flex h-16 items-center border-b border-hairline px-4",
            collapsed ? "justify-center" : "justify-between",
          )}
        >
          {!collapsed && <Brand collapsed={false} />}
          <button
            onClick={onToggleCollapse}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            className="rounded-lg p-1.5 text-content-muted transition-colors hover:bg-surface-muted hover:text-content"
          >
            {collapsed ? <PanelLeft className="size-5" /> : <PanelLeftClose className="size-5" />}
          </button>
        </div>

        <RolePill role={role} adminTier={adminAccess?.tier} collapsed={collapsed} />
        {role === "admin" ? (
          <GroupedNavList groups={adminGroups} collapsed={collapsed} pendingRequests={pendingRequests} onExpand={onToggleCollapse} />
        ) : (
          <NavList
            items={navItems}
            collapsed={collapsed}
            unreadMessages={unreadMessages}
            pendingRequests={pendingRequests}
          />
        )}

        <div className="border-t border-hairline px-3 py-3">
          <SidebarFooter collapsed={collapsed} role={role} />
        </div>
      </aside>

      {/* Mobile drawer */}
      <div
        className={cn(
          "fixed inset-0 z-50 md:hidden",
          mobileOpen ? "pointer-events-auto" : "pointer-events-none",
        )}
        aria-hidden={!mobileOpen}
      >
        <div
          className={cn(
            "absolute inset-0 bg-content/35 transition-opacity duration-200",
            mobileOpen ? "opacity-100" : "opacity-0",
          )}
          onClick={onCloseMobile}
        />
        <aside
          className={cn(
            "absolute left-0 top-0 flex h-full w-[17rem] max-w-[82vw] flex-col border-r border-hairline bg-surface-card shadow-[var(--shadow-pop)] transition-transform duration-200",
            mobileOpen ? "translate-x-0" : "-translate-x-full",
          )}
        >
          <div className="flex h-16 items-center justify-between border-b border-hairline px-4">
            <Brand collapsed={false} />
            <button
              onClick={onCloseMobile}
              aria-label="Close menu"
              className="rounded-lg p-1.5 text-content-muted transition-colors hover:bg-surface-muted hover:text-content"
            >
              <X className="size-5" />
            </button>
          </div>
          <RolePill role={role} adminTier={adminAccess?.tier} collapsed={false} />
          {role === "admin" ? (
            <GroupedNavList
              groups={adminGroups}
              collapsed={false}
              pendingRequests={pendingRequests}
              onNavigate={onCloseMobile}
            />
          ) : (
            <NavList
              items={navItems}
              collapsed={false}
              unreadMessages={unreadMessages}
              pendingRequests={pendingRequests}
              onNavigate={onCloseMobile}
            />
          )}
          <div className="border-t border-hairline px-3 py-3">
            <SidebarFooter collapsed={false} onNavigate={onCloseMobile} role={role} />
          </div>
        </aside>
      </div>
    </>
  );
}

/**
 * A link in the sidebar footer. Generalised from the old SettingsLink so
 * Support can sit beside Settings without a second copy of the same styling.
 */
function FooterLink({
  href,
  label,
  icon: Icon,
  collapsed,
  onNavigate,
  accent = false,
}: {
  href: string;
  label: string;
  icon: LucideIcon;
  collapsed: boolean;
  onNavigate?: () => void;
  /** Gold treatment — used for the Pro plan entry. */
  accent?: boolean;
}) {
  const pathname = usePathname();
  const active = pathname === href;
  return (
    <Link
      href={href}
      onClick={onNavigate}
      title={collapsed ? label : undefined}
      className={cn(
        "flex items-center gap-3 rounded-lg px-2.5 py-2 text-sm font-medium transition-colors",
        collapsed && "justify-center px-0",
        active
          ? "bg-surface-subtle font-semibold text-content [&>svg]:text-brand"
          : "text-content-soft hover:bg-surface-muted hover:text-content",
        // Gold sits on top of the resting state only. An accented link that is
        // also the ACTIVE one keeps the active background, so "where am I" never
        // loses to "what tier am I".
        accent && !active && "text-[#8A5A08] hover:bg-[#FBF3E4]",
      )}
    >
      <Icon className="size-[1.15rem] shrink-0" />
      {!collapsed && label}
    </Link>
  );
}

/**
 * Support + Settings. Support is shown to admins too — an admin is still a
 * user of the product, and hiding it would mean the person answering tickets
 * cannot see what the flow looks like from the other side.
 */
function SidebarFooter({
  collapsed,
  role,
  onNavigate,
}: {
  collapsed: boolean;
  role: UserRole;
  onNavigate?: () => void;
}) {
  // Plans are a runtime flag, not a build-time one, so the entry has to be
  // decided here rather than baked in. `enabled` is false while loading, which
  // is the right way round: a link that appears a beat late is unremarkable,
  // one that appears and then vanishes looks broken.
  const { enabled: billingEnabled, isPro } = useEntitlements();

  return (
    <div className="flex flex-col gap-1">
      {billingEnabled && role !== "admin" && (
        <FooterLink
          href="/dashboard/billing"
          label={isPro ? "Plan · Pro" : "Plan & billing"}
          icon={isPro ? Sparkles : CreditCard}
          collapsed={collapsed}
          onNavigate={onNavigate}
          accent={isPro}
        />
      )}
      <FooterLink
        href="/dashboard/support"
        label="Influnet Support"
        icon={LifeBuoy}
        collapsed={collapsed}
        onNavigate={onNavigate}
      />
      {role !== "admin" && (
        <FooterLink
          href="/dashboard/settings"
          label="Settings"
          icon={Settings}
          collapsed={collapsed}
          onNavigate={onNavigate}
        />
      )}
    </div>
  );
}
