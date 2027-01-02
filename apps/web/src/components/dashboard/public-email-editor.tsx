"use client";

/** The switch and the address for the email on a creator's public page (migration 307). */
import { useState } from "react";
import { toast } from "sonner";
import { PUBLIC_EMAIL_TEXT, cleanPublicEmail, isPublicEmail, suggestPublicEmail } from "@influnet/core";
import { apiFetch } from "@/lib/api-client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SectionCard } from "@/components/ui/section-card";
import { Switch } from "@/components/ui/switch";

export function PublicEmailEditor({ initial, bio, loginEmail }: { initial: string | null; bio?: string | null; loginEmail?: string | null }) {
  const [shown, setShown] = useState(initial);
  const [text, setText] = useState(initial ?? suggestPublicEmail(bio, loginEmail));
  const [busy, setBusy] = useState(false);

  async function save(next: string | null) {
    if (next !== null && !isPublicEmail(next)) return void toast.error(PUBLIC_EMAIL_TEXT.bad);
    setBusy(true);
    const res = await apiFetch("/api/profile", { method: "PATCH", body: JSON.stringify({ public_email: next }) });
    setBusy(false);
    if (!res.ok) return void toast.error(res.error || "Could not save that.");
    setShown(next);
    toast.success(next ? "Your email is on your page." : "Your email is hidden.");
  }
  const typed = cleanPublicEmail(text);

  return (
    <SectionCard title={PUBLIC_EMAIL_TEXT.title}>
      <div className="flex items-center justify-between gap-4">
        <p className="text-sm text-content-muted">{PUBLIC_EMAIL_TEXT.hint}</p>
        <Switch checked={!!shown} disabled={busy} onCheckedChange={(on) => void save(on ? typed : null)} label={PUBLIC_EMAIL_TEXT.title} />
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <Input type="email" aria-label="Email to show" className="min-w-0 flex-1" value={text} disabled={busy} placeholder="you@example.com" onChange={(e) => setText(e.target.value)} />
        {shown && typed !== shown && <Button variant="brand" disabled={busy} onClick={() => void save(typed)}>Save</Button>}
      </div>
    </SectionCard>
  );
}
