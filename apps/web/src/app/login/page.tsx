"use client";

import { safeNextPath } from "@/lib/safe-next";
import React, { useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter, useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { canFinishSignup } from "@/lib/finish-signup";
import { recordWebSignIn } from "@/lib/web-accounts";
import { loginsFor } from "@/lib/team-email";
import { track } from "@/lib/analytics";
import { AlertTriangle, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";

export default function LoginPage() {
  return (
    <React.Suspense fallback={null}>
      <LoginContent />
    </React.Suspense>
  );
}

function LoginContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextParam = safeNextPath(searchParams.get("next"));
  // The console team signs in here too. It only decides which login is tried first.
  const team = searchParams.get("team") === "1" || !!nextParam?.startsWith("/dashboard/admin");
  // Reflected from the URL (e.g. the "check your email" hint after signup).
  // React escapes it, but cap the length so it can't be abused for phishing.
  // `ended` is why this browser was signed out (lib/api-client.ts).
  const ended = searchParams.get("ended");
  const message =
    ended === "replaced"
      ? "You were signed out because your account was opened in another browser."
      : ended === "removed"
        ? "This browser was signed out from your account settings."
        : ended === "suspended"
        ? "Your Influnet account is suspended. Write to support@influnet.io if you think this is a mistake."
        : searchParams.get("message")?.slice(0, 120) || null;
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [isLoading, setIsLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setIsLoading(true);
    try {
      const sb = createClient();
      const [first, second] = loginsFor(email, team);
      let { data, error: authError } = await sb.auth.signInWithPassword({ email: first, password });
      if (authError?.code === "invalid_credentials" && second) {
        const other = await sb.auth.signInWithPassword({ email: second, password });
        if (!other.error || other.error.code !== "invalid_credentials") ({ data, error: authError } = other);
      }
      if (authError) {
        setError(authError.message);
        return;
      }
      if (data.session && data.user) {
        // Recover a registration that couldn't complete at signup time. When
        // email confirmation is enabled, signUp returns no session, so the
        // profile can't be created until first login. Modern signups store the
        // phone-OTP token SERVER-SIDE (pending_registrations, migration 105)
        // and store nothing here — the !profile recovery below then rebuilds
        // from user_metadata + that row on any device.
        //
        // This legacy block replays payloads written to localStorage before
        // that migration: such a value is a full registration JSON, and posting
        // it straight back still works (register_profile is idempotent, ON
        // CONFLICT). New signups never write it, so it quietly stops firing.
        try {
          const pending = localStorage.getItem("influnet_pending_registration");
          if (pending) {
            const res = await fetch("/api/auth/register", {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${data.session.access_token}`,
              },
              body: pending,
            });
            if (res.ok) {
              localStorage.removeItem("influnet_pending_registration");
              void fetch("/api/verification", {
                method: "POST",
                headers: { Authorization: `Bearer ${data.session.access_token}` },
              }).catch(() => {});
            } else if (res.status === 403) {
              // Mobile verification lapsed before the email was confirmed (the
              // token is good for 30 minutes). Say so instead of dropping the
              // user into the app with no profile row.
              const body = await res.json().catch(() => ({}));
              if (canFinishSignup(body?.reason)) {
                localStorage.removeItem("influnet_pending_registration");
                router.push("/signup/finish");
                return;
              }
            }
          }
        } catch {
          /* best-effort; fall through to normal routing */
        }

        let { data: profile } = await sb
          .from("profiles")
          .select("role")
          .eq("id", data.user.id)
          .maybeSingle();

        // Still no profile. The localStorage replay above only fires in the
        // browser that filled the wizard — confirm the email on a different
        // device (or sign up on mobile, which stashes nothing) and there is
        // nothing to replay. Without this the user lands in the dashboard with
        // no profile row: the shell guards every read on `if (profile)`, so it
        // renders a signed-in app with no role, no name and no way back.
        //
        // The answers aren't gone: both wizards pass them to signUp as
        // `options.data`, so they're on the auth user server-side. An empty POST
        // asks the API to rebuild from those.
        if (!profile) {
          const res = await fetch("/api/auth/register", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${data.session.access_token}`,
            },
            body: "{}",
          });

          if (res.ok) {
            void fetch("/api/verification", {
              method: "POST",
              headers: { Authorization: `Bearer ${data.session.access_token}` },
            }).catch(() => {});
            ({ data: profile } = await sb
              .from("profiles")
              .select("role")
              .eq("id", data.user.id)
              .maybeSingle());
          } else {
            const body = await res.json().catch(() => ({}));
            // Mobile verification can't be inherited, and rebuilding must never
            // be a way around the OTP gate: they confirm the number again there.
            if (canFinishSignup(body?.reason)) {
              router.push("/signup/finish");
              return;
            }
            setError(body?.error || "We couldn't finish setting up your account. Please try again in a moment.");
            await sb.auth.signOut();
            return;
          }
        }

        // Remember this account so the switcher can list it and switch back to
        // it without a password. `name` is a second read rather than folded
        // into the one above so the recovery branch keeps its narrow select.
        // profiles has no avatar column (it lives on influencer_profiles /
        // business_profiles) — asking for one failed the whole read, so no
        // account ever got its name here. The account menu fills the avatar in
        // once the dashboard has loaded it.
        try {
          const { data: full } = await sb
            .from("profiles")
            .select("name")
            .eq("id", data.user.id)
            .maybeSingle();
          const f = full as { name?: string | null } | null;
          recordWebSignIn(data.session, {
            email: data.user.email ?? email,
            name: f?.name ?? null,
            avatarUrl: null,
          });
        } catch {
          /* the switcher just won't have this account until next sign-in */
        }

        const role = (profile as { role?: string } | null)?.role;
        track("login_completed", { role: role ?? null, adding_account: searchParams.get("add") === "1" });
        // A full reload (not router.push) when adding a second account: the
        // previous account's data is cached all over the client tree, and the
        // server needs to re-read the new session cookie from scratch.
        const adding = searchParams.get("add") === "1";
        const dest =
          role === "admin" ? nextParam || "/dashboard/admin" : nextParam || "/dashboard";
        if (adding) {
          window.location.href = dest;
        } else {
          router.push(dest);
        }
      }
    } catch {
      setError("An unexpected error occurred");
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="relative flex h-[100dvh] items-center justify-center overflow-hidden bg-surface px-4 py-6">

      <div className="relative z-10 flex max-h-full w-full max-w-md flex-col overflow-y-auto py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <div className="mb-8 text-center">
          <Link href="/" className="mb-6 inline-flex items-center gap-2.5">
            <Image src="/influet_logo.png" alt="" width={36} height={36} className="size-9" />
            <span className="text-2xl font-bold tracking-tight text-content">influnet</span>
          </Link>
          <h1 className="text-3xl font-semibold tracking-tight text-content">{team ? "Admin console" : "Welcome back"}</h1>
          <p className="mt-1.5 text-sm text-content-soft">
            {team ? "Sign in with your team password. It is separate from your app password." : "Sign in to your account to continue."}
          </p>
        </div>

        <div className="rounded-xl border border-hairline bg-surface-card p-8 shadow-[var(--shadow-raised)]">
          {message && !error && (
            <div className="mb-5 rounded-xl border border-brand/20 bg-brand-soft px-4 py-3 text-sm font-semibold text-brand-strong">
              {message}
            </div>
          )}
          {error && (
            <div className="mb-5 flex items-center gap-2 rounded-xl border border-danger/20 bg-danger-soft px-4 py-3 text-sm font-semibold text-danger">
              <AlertTriangle className="size-4 shrink-0" />
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="flex flex-col gap-5">
            <div>
              <Label htmlFor="email">Email address</Label>
              <Input
                id="email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@company.com"
                required
              />
            </div>
            <div>
              <Label htmlFor="password">Password</Label>
              <Input
                id="password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                required
              />
            </div>
            <Button type="submit" variant="brand" size="xl" className="mt-1 w-full" disabled={isLoading}>
              {isLoading ? (
                <>
                  <Loader2 className="animate-spin" /> Signing in…
                </>
              ) : (
                "Sign in"
              )}
            </Button>
          </form>

          <div className="mt-7 border-t border-hairline pt-5 text-center">
            <Link
              href={team ? "/reset-password?team=1" : "/reset-password"}
              className="text-sm font-bold text-brand transition-colors hover:text-brand-strong"
            >
              Forgot password?
            </Link>
            <Link
              href={team ? "/login" : "/login?team=1"}
              className="mt-3 block text-xs font-medium text-content-muted transition-colors hover:text-content"
            >
              {team ? "Not on the team? Sign in to Influnet" : "Influnet team? Sign in to the console"}
            </Link>
          </div>
        </div>

        <p className="mt-8 text-center text-sm font-medium text-content-soft">
          Don&rsquo;t have an account?{" "}
          <Link
            href={nextParam ? `/signup?next=${encodeURIComponent(nextParam)}` : "/signup"}
            className="font-bold text-brand transition-colors hover:text-brand-strong"
          >
            Sign up
          </Link>
        </p>
      </div>
    </div>
  );
}
