"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { formatDistanceToNow } from "date-fns";
import { Bell, ChevronRight, Menu, MessageSquare, PanelLeftClose, PanelLeftOpen, Search, Send } from "lucide-react";
import { countsAsUpdate, inboxBucket, inboxTotal, type InboxBucket } from "@influnet/core";
import { useNotificationStore } from "@/store/notification-store";
import { AccountMenu } from "@/components/dashboard/account-menu";
import { CommandPalette } from "@/components/dashboard/command-palette";
import { ThemeButtons } from "@/components/dashboard/admin/console/theme";
import { TodoMenu } from "@/components/dashboard/admin/todo-menu";
import { AdminCrumb } from "@/components/dashboard/admin/console/crumb";
import { GuideLauncher } from "@/components/guides/guide-launcher";
import { cn } from "@/lib/utils";
import { apiFetch } from "@/lib/api-client";
import type { UserRole } from "@/types";

interface DashboardHeaderProps {
  userName: string;
  avatarUrl?: string | null;
  role?: UserRole | null;
  onOpenMobile: () => void;
  /** The admin sidebar shrunk to icons; its open/close button lives in this bar. */
  narrow?: boolean;
  onToggleNarrow?: () => void;
}

export default function DashboardHeader({
  userName,
  avatarUrl,
  role = null,
  onOpenMobile,
  narrow = false,
  onToggleNarrow,
}: DashboardHeaderProps) {
  const [searchOpen, setSearchOpen] = useState(false);
  const {
    summary,
    notifications,
    setNotifications,
    markAsRead,
  } = useNotificationStore();
  const [tab, setTab] = useState<InboxBucket>("primary");
  const [openPanel, setOpenPanel] = useState<"notif" | null>(null);
  const notifRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLDivElement>(null);
  // Admins search from the sidebar, which also takes the "/" key there.
  const hasSearch = role !== "admin";

  // The search affordance has always shown a "/" hint — wire it up. Ignored
  // while typing in a field so it never swallows a real slash.
  useEffect(() => {
    if (!hasSearch) return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const typing =
        !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable);
      if (e.key === "/" && !typing) {
        e.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [hasSearch]);

  useEffect(() => {
    (async () => {
      try {
        const res = await apiFetch<any[]>("/api/notifications");
        if (res.ok && Array.isArray(res.data)) {
          setNotifications(res.data);
        }
      } catch (err) {
        console.error("Failed to fetch notifications:", err);
      }
    })();
  }, [setNotifications]);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!notifRef.current?.contains(t)) {
        setOpenPanel(null);
      }
      if (!searchRef.current?.contains(t)) {
        setSearchOpen(false);
      }
    };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, []);

  // Seeing a tab is the read receipt, for that tab only.
  const showTab = async (bucket: InboxBucket) => {
    setTab(bucket);
    const unreadIds = notifications
      .filter((n) => !n.read_at && (isAdmin || inboxBucket(n.type) === bucket))
      .map((n) => n.id);
    if (unreadIds.length === 0) return;
    markAsRead(unreadIds);
    try {
      await apiFetch("/api/notifications", {
        method: "PATCH",
        body: JSON.stringify({ action: "mark_read", notificationIds: unreadIds }),
      });
    } catch (err) {
      console.error("Failed to mark notifications as read", err);
    }
  };

  const toggleNotifications = () => {
    if (openPanel === "notif") return setOpenPanel(null);
    setOpenPanel("notif");
    void showTab("primary");
  };

  const isAdmin = role === "admin";
  const isCreator = role === "influencer";
  const unreadMessages = summary.unread_messages_count || 0;
  const pending = summary.pending_requests_count || 0;
  const unreadIn = (b: InboxBucket) =>
    notifications.filter((n) => !n.read_at && countsAsUpdate(n.type) && inboxBucket(n.type) === b).length;
  const badge = inboxTotal({
    updates: unreadIn("primary") + unreadIn("secondary"),
    messages: unreadMessages,
    pendingRequests: pending,
    isCreator,
  });
  // Chats have their own row above the list, so their notices are not repeated.
  const shown = isAdmin
    ? notifications
    : notifications.filter((n) => n.type !== "message" && inboxBucket(n.type) === tab);
  const doors = [
    { href: "/dashboard/messages", icon: MessageSquare, title: "Messages", count: unreadMessages,
      body: unreadMessages ? `${unreadMessages} unread` : "Your chats" },
    { href: "/dashboard/requests", icon: Send, title: isCreator ? "Requests" : "Sent requests", count: isCreator ? pending : 0,
      body: isCreator
        ? pending ? `${pending} waiting for your answer` : "From brands"
        : pending ? `${pending} waiting on creators` : "What you sent to creators" },
  ];

  return (
    <header className={cn("sticky top-0 z-40 flex items-center gap-3 border-b border-hairline bg-surface-card px-3 sm:px-5", isAdmin ? "h-14" : "h-16")}>
      <button
        onClick={onOpenMobile}
        aria-label="Open menu"
        className="rounded-lg p-2 text-content-soft transition-colors hover:bg-surface-muted hover:text-content md:hidden"
      >
        <Menu className="size-5" />
      </button>

      {isAdmin ? (
        <>
          <button
            type="button"
            onClick={onToggleNarrow}
            aria-label={narrow ? "Open sidebar" : "Shrink sidebar"}
            title={narrow ? "Open sidebar" : "Shrink sidebar"}
            aria-expanded={!narrow}
            className="console-icon-btn console-toggle"
          >
            {narrow ? <PanelLeftOpen className="size-4" /> : <PanelLeftClose className="size-4" />}
          </button>
          <AdminCrumb />
        </>
      ) : (
        <p className="hidden text-sm text-content-soft sm:block">
          Welcome back,{" "}
          <span className="font-bold text-content">{userName}</span>
        </p>
      )}

      {hasSearch && (
      <div className="relative ml-auto" ref={searchRef}>
        <button
          onClick={() => setSearchOpen((v) => !v)}
          aria-label="Search"
          className="hidden items-center gap-2 rounded-xl border border-hairline bg-surface-muted px-3 py-2 text-sm text-content-muted transition-colors hover:border-hairline-strong hover:text-content-soft lg:flex lg:w-64"
        >
          <Search className="size-4" />
          <span>Search…</span>
          <kbd className="ml-auto rounded border border-hairline-strong bg-surface-card px-1.5 py-0.5 text-[0.625rem] font-semibold">
            /
          </kbd>
        </button>

        {/* Mobile: the full bar doesn't fit, so just the icon. */}
        <button
          onClick={() => setSearchOpen((v) => !v)}
          aria-label="Search"
          className="rounded-xl p-2.5 text-content-soft transition-colors hover:bg-surface-muted hover:text-content lg:hidden"
        >
          <Search className="size-5" />
        </button>

        <CommandPalette
          open={searchOpen}
          onClose={() => setSearchOpen(false)}
          role={role}
        />
      </div>
      )}

      <div className={cn("ml-auto flex items-center gap-1", hasSearch && "lg:ml-3")}>
        {isAdmin && <TodoMenu />}
        {isAdmin && <ThemeButtons />}
        <GuideLauncher role={role} />

        {/* Notifications */}
        <div className="relative" ref={notifRef}>
          <button
            onClick={toggleNotifications}
            aria-label={badge > 0 ? `Notifications, ${badge} new` : "Notifications"}
            aria-expanded={openPanel === "notif"}
            className={cn(
              "relative rounded-xl p-2.5 transition-colors",
              openPanel === "notif"
                ? "bg-surface-muted text-content"
                : "text-content-soft hover:bg-surface-muted hover:text-content",
            )}
          >
            <Bell className="size-5" />
            {badge > 0 && (
              <span className="absolute right-1.5 top-1.5 flex min-w-4 items-center justify-center rounded-full bg-brand-2 px-1 text-[0.5625rem] font-bold text-white">
                {badge > 9 ? "9+" : badge}
              </span>
            )}
          </button>

          {openPanel === "notif" && (
            <div className="absolute right-0 mt-2 w-[min(22rem,calc(100vw-1.5rem))] overflow-hidden rounded-2xl border border-hairline bg-surface-card shadow-[var(--shadow-pop)]">
              <div className="flex items-center justify-between border-b border-hairline px-4 py-3">
                <h3 className="text-sm font-bold text-content">Notifications</h3>
              </div>
              {!isAdmin && (
                <div className="flex border-b border-hairline px-2" role="tablist" aria-label="Notifications">
                  {(["primary", "secondary"] as const).map((b) => {
                    const n = unreadIn(b) + (b === "primary" ? unreadMessages + (isCreator ? pending : 0) : 0);
                    return (
                      <button
                        key={b}
                        type="button"
                        role="tab"
                        aria-selected={tab === b}
                        onClick={() => void showTab(b)}
                        className={cn(
                          "flex flex-1 items-center justify-center gap-1.5 py-2.5 text-sm font-semibold transition-colors",
                          tab === b ? "text-content shadow-[inset_0_-2px_0_var(--brand)]" : "text-content-muted hover:text-content",
                        )}
                      >
                        {b === "primary" ? "Primary" : "Secondary"}
                        {n > 0 && (
                          <span className="rounded-full bg-brand-soft px-1.5 text-[0.625rem] font-bold text-brand-strong">{n > 99 ? "99+" : n}</span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
              <div className="max-h-[min(420px,calc(100dvh-10rem))] overflow-y-auto">
                {!isAdmin && tab === "primary" && doors.map((d) => (
                  <Link
                    key={d.href}
                    href={d.href}
                    onClick={() => setOpenPanel(null)}
                    className="flex items-center gap-3 border-b border-hairline px-4 py-3 transition-colors hover:bg-surface-muted"
                  >
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-brand-soft text-brand-strong">
                      <d.icon className="size-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold text-content">{d.title}</span>
                      <span className="block truncate text-xs text-content-soft">{d.body}</span>
                    </span>
                    {d.count > 0 && (
                      <span className="flex min-w-5 items-center justify-center rounded-full bg-brand-2 px-1.5 text-[0.6875rem] font-bold leading-5 text-white">
                        {d.count > 99 ? "99+" : d.count}
                      </span>
                    )}
                    <ChevronRight className="size-4 text-content-muted" />
                  </Link>
                ))}
                {shown.length === 0 ? (
                  <p className="px-4 py-10 text-center text-sm text-content-muted">
                    You&rsquo;re all caught up.
                  </p>
                ) : (
                  shown.map((n) => (
                    <Link
                      key={n.id}
                      href={n.link || "#"}
                      onClick={() => setOpenPanel(null)}
                      className={cn(
                        "block border-b border-hairline px-4 py-3 transition-colors last:border-0 hover:bg-surface-muted",
                        !n.read_at && "bg-brand-soft/40",
                      )}
                    >
                      <p className="text-sm font-semibold text-content">{n.title}</p>
                      <p className="mt-0.5 line-clamp-2 text-xs text-content-soft">{n.body}</p>
                      <span className="mt-1 block text-[0.625rem] font-semibold uppercase tracking-wide text-content-muted">
                        {formatDistanceToNow(new Date(n.created_at), { addSuffix: true })}
                      </span>
                    </Link>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        {/* Account menu — identity, multi-account switcher, settings, sign out */}
        <AccountMenu userName={userName} avatarUrl={avatarUrl} role={role} />
      </div>
    </header>
  );
}
