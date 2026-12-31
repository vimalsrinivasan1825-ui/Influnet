"use client";

import { useState } from "react";
import { Fingerprint, Loader2 } from "lucide-react";
import { startAuthentication, startRegistration } from "@simplewebauthn/browser";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/api-client";

type Started = { kind: "register" | "open"; options: never; error?: string };

/** Ask the Mac, then the server. Throws a sentence for the screen. Used by the control room too, to change Macs. */
export async function askThisMac(replace = false): Promise<void> {
  const more = replace ? { replace } : {};
  const start = await apiFetch<Started>("/api/admin/mac", { method: "POST", body: JSON.stringify({ step: "start", ...more }) });
  if (!start.ok || !start.data) throw new Error(start.data?.error ?? "Could not start. Please try again.");
  const { kind, options } = start.data;
  let response;
  try {
    response = kind === "register" ? await startRegistration({ optionsJSON: options }) : await startAuthentication({ optionsJSON: options });
  } catch (e) {
    const name = (e as Error)?.name;
    throw new Error(
      name === "NotAllowedError" ? "The fingerprint was cancelled, or this is not the registered Mac."
        : "This browser cannot use the Mac's fingerprint. Open this page in Chrome on your Mac.",
    );
  }
  const done = await apiFetch<{ error?: string }>("/api/admin/mac", { method: "POST", body: JSON.stringify({ step: "finish", kind, response, ...more }) });
  if (!done.ok) throw new Error(done.data?.error ?? "Could not check the fingerprint. Please try again.");
}

/** The developer login's door: register this Mac once, then a fingerprint each time (lib/owner-door.ts). */
export function MacGate({ setup }: { setup: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const go = async () => {
    setBusy(true);
    setError("");
    try {
      await askThisMac();
      // Everything on the page was asked for with the door shut. Start again.
      window.location.reload();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <div className="mx-auto flex max-w-md flex-col items-center px-4 py-14 text-center">
      <div className="mb-4 flex size-14 items-center justify-center rounded-2xl bg-brand/10 text-brand ring-8 ring-brand/5">
        <Fingerprint className="size-7" />
      </div>
      <h2 className="text-xl font-bold text-content">{setup ? "Register this Mac" : "Use your fingerprint"}</h2>
      <p className="mt-2 text-sm leading-relaxed text-content-soft">
        {setup
          ? "After this, your login opens only on this Mac, with your fingerprint. If you are asked where to save it, choose this device or your Chrome profile."
          : "This login opens only on your registered Mac."}
      </p>
      <Button variant="brand" className="mt-6 w-full" disabled={busy} onClick={go}>
        {busy ? <Loader2 className="size-4 animate-spin" /> : <Fingerprint className="size-4" />}
        {setup ? "Register this Mac" : "Open with fingerprint"}
      </Button>
      {error && <p role="alert" className="mt-4 text-sm text-danger">{error}</p>}
    </div>
  );
}
