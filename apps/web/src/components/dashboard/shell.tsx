"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter, usePathname } from "next/navigation";
import Image from "next/image";
import { toast } from "sonner";
import { BusinessCheckCard } from "@/components/dashboard/business-check";
import { createClient } from "@/lib/supabase/client";
import type { StreamChat } from "stream-chat";
import { apiFetch } from "@/lib/api-client";
import { openChat } from "@/lib/stream-client";
import DashboardSidebar from "@/components/dashboard/sidebar";
import { AdminSidebar } from "@/components/dashboard/admin/console/sidebar";
import { useAdminConsole } from "@/components/dashboard/admin/console/theme";
import DashboardHeader from "@/components/dashboard/header";
import { GuideRoot } from "@/components/guides/guide-root";
import { AnnouncementHost } from "@/components/dashboard/announcement-host";
import { ProPaymentPopup } from "@/components/dashboard/pro-payment-popup";
import { useNotificationStore, NotificationItem } from "@/store/notification-store";
import { useAuthStore } from "@/store/auth-store";
import { PeekProvider } from "@/components/dashboard/admin/person-peek";
import { useAdminAccess } from "@/lib/hooks/use-admin-tier";
import type { UserRole } from "@/types";

const THEME_CLASS: Record<UserRole, string> = {
  business_owner: "theme-brand",
  influencer: "theme-creator",
  admin: "theme-admin",
};

/**
 * Which notification types are worth interrupting someone for.
 *
 * 'message' is deliberately absent: Stream Chat already surfaces new messages
 * (badge, and the conversation itself if it's open), so a toast per chat
 * message would be a second, noisier copy of something the user can already
 * see. Everything else here is a state change on a deal that the user cannot
 * find out about any other way without reloading.
 *
 * Keys mirror NotificationType in @/lib/notify.
 */
const TOASTABLE: Record<string, string> = {
  collab_request: "New collaboration request",
  collab_accepted: "Request accepted",
  collab_declined: "Request declined",
  project_stage: "Project updated",
  project_cancel: "Project cancellation",
  support: "Influnet Support",
};

export default function DashboardShell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { user, token, setUser, setToken, setLoading } = useAuthStore();
  const { summary, setSummary, setUnreadMessages, addNotification } = useNotificationStore();
  const [role, setRole] = useState<UserRole | null>(null);
  const [userName, setUserName] = useState("");
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [isLoaded, setIsLoaded] = useState(false);
  const [approvalStatus, setApprovalStatus] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  // Restore the desktop collapse preference.
  useEffect(() => {
    setCollapsed(localStorage.getItem("influnet_sidebar_collapsed") === "1");
  }, []);

  const toggleCollapse = () => {
    setCollapsed((c) => {
      const next = !c;
      localStorage.setItem("influnet_sidebar_collapsed", next ? "1" : "0");
      return next;
    });
  };

  useEffect(() => {
    const sb = createClient();

    const loadSession = async () => {
      try {
        // Cached display info for instant paint; the token always comes from
        // the live Supabase session below, never from storage.
        const stored = localStorage.getItem("influnet_user");
        let token: string | null = null;

        if (stored) {
          const user = JSON.parse(stored);
          setUser(user);
          setRole(user.role);
          setUserName(user.name || "User");
          setAvatarUrl(user.avatarUrl || user.logoUrl || null);
        }

        const {
          data: { session },
        } = await sb.auth.getSession();
        if (session) {
          token = session.access_token;
          setToken(token);

          const { data: profile, error: profileError } = await sb
            .from("profiles")
            .select("role, name")
            .eq("id", session.user.id)
            .single();

          // Signed in, and there is no profile at all: the signup never finished.
          if (profileError?.code === "PGRST116") {
            router.replace("/signup/finish");
            return;
          }

          if (profile) {
            const p = profile as { role: UserRole; name: string | null };
            setRole(p.role);
            setUserName(p.name || "User");
            setUser({ ...session.user, role: p.role, name: p.name } as any);

            if (p.role === "business_owner") {
              // Must go through the RPC: migration 053 revoked direct selects on
              // business_profiles beyond (user_id, company_name, industry).
              const { data: bizJson } = await sb.rpc("get_own_business_profile");
              const biz = bizJson as { approval_status?: string } | null;

              if (biz?.approval_status) {
                setApprovalStatus(biz.approval_status);
              }
            }

            // No role-based redirect here any more: /dashboard renders the
            // right analytics view for both roles itself, so the shell no
            // longer needs to bounce creators to a separate URL. The old
            // /dashboard/influencer route redirects here server-side.
          }
        } else {
          localStorage.removeItem("influnet_user");
          setUser(null);
          setToken(null);
          router.push("/login");
          return;
        }

        setLoading(false);
        setIsLoaded(true);

        if (token) {
          const notifRes = await apiFetch<any>("/api/notifications/summary");
          if (notifRes.ok && notifRes.data) {
            // The message count is owned by the Stream effect below; the server
            // always returns 0 for it, so don't let this clobber a live count.
            setSummary({
              ...notifRes.data,
              unread_messages_count:
                useNotificationStore.getState().summary.unread_messages_count,
            });
          }
        }
      } catch (error) {
        console.error("Failed to load session:", error);
        setLoading(false);
        setIsLoaded(true);
      }
    };

    loadSession();
  }, [router, setUser, setToken, setLoading, setSummary]);

  // Read inside the realtime handler without making the subscription depend on
  // it — otherwise every navigation would tear down and rebuild the channel.
  const pathnameRef = useRef(pathname);
  useEffect(() => {
    pathnameRef.current = pathname;
  }, [pathname]);

  // Same treatment, same reason. The effect below owns the Stream Chat
  // connection as well as the realtime channel, so anything in its dependency
  // list can force a chat reconnect. `router` is only ever used inside a toast
  // callback; listing it would let a router identity change disconnect and
  // re-establish the chat client for no reason at all.
  const routerRef = useRef(router);
  useEffect(() => {
    routerRef.current = router;
  }, [router]);

  useEffect(() => {
    if (!user?.id || !token) return;
    const sb = createClient();

    let streamClient: StreamChat | null = null;
    let cancelled = false;

    // Refresh the notification + pending-request counts from our API, while
    // preserving the Stream-owned message count so it isn't stomped by the
    // server's hardcoded 0.
    const refreshSummary = async () => {
      try {
        const notifRes = await apiFetch<any>("/api/notifications/summary");
        if (notifRes.ok && notifRes.data) {
          setSummary({
            ...notifRes.data,
            unread_messages_count:
              useNotificationStore.getState().summary.unread_messages_count,
          });
        }
      } catch (err) {
        console.error("Failed to update notifications summary:", err);
      }
    };

    // Push the live Stream unread total into the store. Prefer the count on the
    // event payload, falling back to the connected user's tracked total.
    const syncMessageCount = (event?: { total_unread_count?: number }) => {
      const count =
        event?.total_unread_count ??
        (streamClient?.user as { total_unread_count?: number } | undefined)
          ?.total_unread_count ??
        0;
      setUnreadMessages(count);
    };

    const channel = sb
      .channel("global-notifications")
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "notifications",
          filter: `user_id=eq.${user.id}`,
        },
        (payload) => {
          const notif = payload.new as NotificationItem;
          addNotification(notif);
          refreshSummary();

          // An in-app toast is the only thing that tells someone already using
          // the app that the other side just moved. The bell count changing is
          // too quiet to notice; a push notification isn't delivered to a
          // foregrounded browser tab.
          const heading = TOASTABLE[notif.type];
          if (!heading) return; // 'message' and anything unknown: stay quiet.

          // Don't toast about the page they're already looking at — they can
          // see the change happen. Compare paths only, so a query string
          // (?conv=…) doesn't defeat the check.
          const target = notif.link ? notif.link.split("?")[0].split("#")[0] : null;
          if (target && target === pathnameRef.current) return;

          toast(notif.title || heading, {
            description: notif.body || undefined,
            duration: 6000,
            ...(notif.link
              ? {
                  action: {
                    label: "View",
                    onClick: () => routerRef.current.push(notif.link as string),
                  },
                }
              : {}),
          });
        },
      )
      .subscribe();

    const initStream = async () => {
      try {
        // Shared with the Messages page, whichever asks first. Listeners go on
        // either way, so the badge is live even when that page connected.
        const chat = await openChat(user.id);
        if (!chat) return;
        await chat.ready;
        if (cancelled) return;
        streamClient = chat.client;

        // Reconcile the badge with the real unread total right after connecting,
        // so pre-existing unread messages show up without opening the module.
        syncMessageCount();

        streamClient.on("notification.message_new", syncMessageCount);
        streamClient.on("notification.mark_read", syncMessageCount);
        streamClient.on("message.new", syncMessageCount);
        streamClient.on("message.read", syncMessageCount);
      } catch (err) {
        console.error("Failed to init Stream Chat for notifications:", err);
      }
    };
    initStream();

    return () => {
      cancelled = true;
      sb.removeChannel(channel);
      if (streamClient) {
        streamClient.off("notification.message_new", syncMessageCount);
        streamClient.off("notification.mark_read", syncMessageCount);
        streamClient.off("message.new", syncMessageCount);
        streamClient.off("message.read", syncMessageCount);
        // Do NOT disconnectUser here: the Messages page shares this singleton
        // connection, and disconnecting would break its live chat.
      }
    };
  }, [user?.id, token, setSummary, setUnreadMessages, addNotification]);

  // Coming back to a tab whose login was ended elsewhere: any API call answers
  // that, and apiFetch then signs this browser out with the reason.
  useEffect(() => {
    if (!token) return;
    let last = Date.now();
    const check = () => {
      if (document.visibilityState !== "visible" || Date.now() - last < 60_000) return;
      last = Date.now();
      void apiFetch("/api/access").catch(() => {});
    };
    document.addEventListener("visibilitychange", check);
    return () => document.removeEventListener("visibilitychange", check);
  }, [token]);

  const themeClass = role ? THEME_CLASS[role] : "theme-brand";

  const { access: adminAccess } = useAdminAccess(role === "admin");

  useAdminConsole(role === "admin");

  if (!isLoaded) {
    return (
      <div className={`${themeClass} flex min-h-screen items-center justify-center bg-surface`}>
        <div className="flex flex-col items-center gap-4">
          <Image
            src="/influet_logo.png"
            alt=""
            width={44}
            height={44}
            className="size-11 animate-pulse"
          />
          <p className="text-sm font-medium text-content-muted">Loading your workspace…</p>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`${themeClass} flex min-h-screen bg-surface text-content`}
      style={{ "--sidebar-w": collapsed ? "4.5rem" : "15rem" } as React.CSSProperties}
    >
      {role === "admin" ? (
        <AdminSidebar
          access={adminAccess}
          narrow={collapsed}
          pending={summary.pending_requests_count || 0}
          onExpand={toggleCollapse}
          mobileOpen={mobileOpen}
          onCloseMobile={() => setMobileOpen(false)}
        />
      ) : (
        <DashboardSidebar
          role={role || "influencer"}
          unreadMessages={summary.unread_messages_count || 0}
          pendingRequests={summary.pending_requests_count || 0}
          collapsed={collapsed}
          onToggleCollapse={toggleCollapse}
          mobileOpen={mobileOpen}
          onCloseMobile={() => setMobileOpen(false)}
        />
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <DashboardHeader
          userName={userName}
          avatarUrl={avatarUrl}
          role={role}
          onOpenMobile={() => setMobileOpen(true)}
          narrow={collapsed}
          onToggleNarrow={toggleCollapse}
        />
        <main className="flex-1">
          {/* Admin broadcasts shown in-app (migration 157). */}
          <AnnouncementHost />
          {role === "influencer" && <ProPaymentPopup />}
          {role === "business_owner" && approvalStatus !== null && approvalStatus !== "approved" && <BusinessCheckCard />}
          {role === "admin" ? <PeekProvider>{children}</PeekProvider> : children}
        </main>
      </div>
      {role !== "admin" && <GuideRoot role={role} />}
    </div>
  );
}
