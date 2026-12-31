"use client";

/**
 * "Let Claude in?" The page Claude opens when a super admin presses Connect
 * there. It always asks for a new code from the authenticator app: the server
 * refuses a code older than 5 minutes (api/admin/mcp/connect).
 */

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ShieldCheck } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { createClient } from "@/lib/supabase/client";
import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { DeveloperGate } from "@/components/dashboard/admin/developer-gate";
import { CodeForm } from "@/components/dashboard/admin/mfa-gate";

type App = "claude" | "this_computer";

function Connect() {
  const query = useSearchParams().toString();
  const [asked, setAsked] = useState<{ app: App; enabled: boolean } | null>(null);
  const [factorId, setFactorId] = useState<string | null>(null);
  const [problem, setProblem] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let gone = false;
    (async () => {
      const [res, factors] = await Promise.all([
        apiFetch<{ app: App; enabled: boolean }>(`/api/admin/mcp/connect?${query}`, { cache: "no-store" }),
        createClient().auth.mfa.listFactors(),
      ]);
      if (gone) return;
      if (!res.ok || !res.data) return setProblem(res.error || "This request could not be checked.");
      const factor = factors.data?.totp?.find((f) => f.status === "verified");
      setAsked(res.data);
      if (!res.data.enabled) setProblem("Claude access is off. Turn it on first, then press Connect in Claude again.");
      else if (!factor) setProblem("Set up two-factor sign-in for your account first, then press Connect in Claude again.");
      else setFactorId(factor.id);
    })().catch(() => !gone && setProblem("This request could not be checked. Please try again."));
    return () => {
      gone = true;
    };
  }, [query]);

  const allow = async (code: string) => {
    setBusy(true);
    setError("");
    const { error: wrong } = await createClient().auth.mfa.challengeAndVerify({ factorId: factorId!, code });
    if (wrong) {
      setBusy(false);
      return setError("That code didn't match. Codes change every 30 seconds, so try the current one.");
    }
    const res = await apiFetch<{ redirect: string }>("/api/admin/mcp/connect", {
      method: "POST",
      body: JSON.stringify(Object.fromEntries(new URLSearchParams(query))),
    });
    if (!res.ok || !res.data) {
      setBusy(false);
      return setError(res.error || "Could not connect Claude. Please try again.");
    }
    window.location.assign(res.data.redirect);
  };

  if (problem) {
    return (
      <Card className="p-6 text-center">
        <h1 className="text-lg font-bold text-content">Claude was not connected</h1>
        <p className="mt-2 text-sm text-content-soft">{problem}</p>
        <ButtonLink href="/dashboard/admin/claude" variant="outline" className="mt-5">
          Open the Claude page
        </ButtonLink>
      </Card>
    );
  }
  if (!asked || !factorId) return <p className="text-center text-sm text-content-muted">Checking this request…</p>;

  return (
    <Card className="p-6">
      <div className="mx-auto mb-4 flex size-12 items-center justify-center rounded-2xl bg-brand/10 text-brand">
        <ShieldCheck className="size-6" />
      </div>
      <h1 className="text-center text-xl font-bold text-content">
        {asked.app === "claude" ? "Let Claude read Influnet?" : "Let a program on this computer read Influnet?"}
      </h1>
      <ul className="mt-4 list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-content-soft">
        <li>It can read the admin pages and reports.</li>
        <li>It cannot see emails, phone numbers or keys.</li>
        <li>It cannot change anything. It can only ask, and you approve each change here.</li>
      </ul>
      <p className="mt-4 rounded-xl border border-warn/30 bg-warn/10 px-4 py-3 text-sm text-content">
        Only continue if you pressed Connect in {asked.app === "claude" ? "Claude" : "Claude Code on this computer"} just
        now. If someone sent you this link, close this page.
      </p>
      <div className="mt-5">
        <CodeForm onSubmit={allow} busy={busy} error={error} submitLabel="Allow" />
      </div>
    </Card>
  );
}

export default function ConnectClaudePage() {
  return (
    <DeveloperGate owner>
      <div className="mx-auto max-w-md px-4 py-10">
        <Suspense>
          <Connect />
        </Suspense>
      </div>
    </DeveloperGate>
  );
}
