import {
  Bot,
  MonitorCog,
  Activity,
  BadgeCheck,
  BadgeIndianRupee,
  BarChart3,
  BellRing,
  Bug,
  CalendarDays,
  ClipboardList,
  ContactRound,
  CreditCard,
  Crown,
  FileSpreadsheet,
  FolderKanban,
  Gauge,
  HandCoins,
  Heart,
  HeartPulse,
  History,
  Inbox,
  KeyRound,
  LineChart,
  ListChecks,
  Mail,
  Layers,
  Megaphone,
  MessageSquareHeart,
  MessageSquareLock,
  MessageSquareMore,
  Phone,
  PlugZap,
  Radar,
  Rocket,
  Send,
  Shield,
  ShieldAlert,
  Smartphone,
  Sparkles,
  Store,
  Ticket,
  Trophy,
  UserMinus,
  UserPlus,
  Users,
  UsersRound,
  type LucideIcon,
} from "lucide-react";
import { canOpenPage, type AdminAccess } from "@/lib/admin-access";

export interface NavItem {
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
export interface NavGroup {
  label: string;
  items: NavItem[];
}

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
      { label: "Reminders", href: "/dashboard/admin/reminders", icon: BellRing },
      { label: "App cards & signup", href: "/dashboard/admin/app-cards", icon: Layers },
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
export function visibleAdminGroups(access: AdminAccess | null): NavGroup[] {
  if (!access) return [];
  if (access.tier === "super") return [...(access.isOwner ? [OWNER_GROUP] : []), ...ADMIN_GROUPS, TEAM_GROUP, ...DEV_GROUPS];
  return [...ADMIN_GROUPS, TEAM_GROUP]
    .map((g) => ({ ...g, items: g.items.filter((i) => canOpenPage(access, i.href.split("?")[0])) }))
    .filter((g) => g.items.length > 0);
}

/** The one owner's pages (migration 266). */
const OWNER_GROUP: NavGroup = {
  label: "Owner",
  items: [
    { label: "Control room", href: "/dashboard/admin/control", icon: MonitorCog },
    { label: "Claude", href: "/dashboard/admin/claude", icon: Bot },
  ],
};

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
