"use client";

/**
 * "Let Claude in?" The page Claude opens when the owner presses Connect there. It
 * always asks for the fingerprint again: the server refuses one older than 5 minutes
 * (api/admin/mcp/connect).
 */

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Fingerprint, ShieldCheck } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { Button, ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { askThisMac } from "@/components/dashboard/admin/mac-gate";

type App = "claude" | "this_computer";

function Connect() {
  const query = useSearchParams().toString();
  const [asked, setAsked] = useState<{ app: App; enabled: boolean } | null>(null);
  const [problem, setProblem] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let gone = false;
    (async () => {
      const res = await apiFetch<{ app: App; enabled: boolean }>(`/api/admin/mcp/connect?${query}`, { cache: "no-store" });
      if (gone) return;
      if (!res.ok || !res.data) return setProblem(res.error || "This request could not be checked.");
      setAsked(res.data);
      if (!res.data.enabled) setProblem("Claude access is off. Turn it on first, then press Connect in Claude again.");
    })().catch(() => !gone && setProblem("This request could not be checked. Please try again."));
    return () => {
      gone = true;
    };
  }, [query]);

  const allow = async () => {
    setBusy(true);
    setError("");
    try {
      await askThisMac();
    } catch (e) {
      setBusy(false);
      return setError((e as Error).message);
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
  if (!asked) return <p className="text-center text-sm text-content-muted">Checking this request…</p>;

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
        <Button variant="brand" className="w-full" disabled={busy} onClick={allow}>
          <Fingerprint className="size-4" />
          {busy ? "Waiting for your fingerprint…" : "Allow with fingerprint"}
        </Button>
        {error && <p role="alert" className="mt-3 text-center text-sm text-danger">{error}</p>}
      </div>
    </Card>
  );
}

export default function ConnectClaudePage() {
  return (
    <>
      <div className="mx-auto max-w-md px-4 py-10">
        <Suspense>
          <Connect />
        </Suspense>
      </div>
    </>
  );
}
