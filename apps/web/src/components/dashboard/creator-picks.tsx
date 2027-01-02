"use client";

/** "Suggested for you" on a business's Home; the app's twin is apps/mobile/components/creator-picks.tsx. */
import { useEffect, useState } from "react";
import Link from "next/link";
import { X } from "lucide-react";
import { PAY_LIMITS, PAY_RANGES, SUGGEST_TEXT, parseStartingPrice, payLabel, samePay, whySuggested, type CreatorSuggestions, type PayRange } from "@influnet/core";
import { apiFetch } from "@/lib/api-client";
import { track } from "@/lib/analytics";
import { Avatar } from "@/components/ui/avatar";
import { Button, ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

const URL_ = "/api/creator-suggestions";
const count = new Intl.NumberFormat("en-IN", { notation: "compact", maximumFractionDigits: 1 });

export function CreatorPicks() {
  const [data, setData] = useState<CreatorSuggestions | null>(null);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [typed, setTyped] = useState("");
  const [hidden, setHidden] = useState<string[]>([]);

  useEffect(() => {
    let live = true;
    void apiFetch<CreatorSuggestions>(URL_).then((r) => live && r.ok && setData(r.data ?? null));
    return () => { live = false; };
  }, []);
  if (!data) return null;

  async function pick(pay: PayRange) {
    setBusy(true);
    setError(null);
    const r = await apiFetch<CreatorSuggestions>(URL_, { method: "POST", body: JSON.stringify(pay) });
    setBusy(false);
    if (!r.ok || !r.data) return setError(r.error ?? "That did not go through. Please try again.");
    track("brand_budget_set");
    setData(r.data);
    setAsking(false);
  }

  async function hide(id: string) {
    setHidden((h) => [...h, id]);
    const r = await apiFetch<CreatorSuggestions>(`${URL_}?creator=${id}`, { method: "DELETE" });
    if (r.ok && r.data) setData(r.data);
    else setHidden((h) => h.filter((x) => x !== id));
  }

  const amount = parseStartingPrice(typed);
  const ok = !!amount && amount >= PAY_LIMITS.least && amount <= PAY_LIMITS.most;
  if (!data.budget || asking) {
    return (
      <Card className="p-5">
        <h2 className="text-lg font-semibold text-content">{SUGGEST_TEXT.ask}</h2>
        <p className="mt-0.5 text-sm text-content-soft">{SUGGEST_TEXT.askNote}</p>
        <div className="mt-4 flex flex-wrap gap-2">
          {PAY_RANGES.map((r) => (
            <button key={payLabel(r)} type="button" disabled={busy} aria-pressed={samePay(data.budget, r)} onClick={() => void pick(r)}
              className={`min-h-10 rounded-full border px-4 text-sm font-medium transition-colors disabled:opacity-50 ${samePay(data.budget, r) ? "border-brand bg-brand text-white" : "border-hairline text-content hover:border-brand"}`}>
              {payLabel(r)}
            </button>
          ))}
        </div>
        <form className="mt-3 flex max-w-md gap-2" onSubmit={(e) => { e.preventDefault(); if (ok && !busy) void pick({ min: null, max: amount }); }}>
          <Input value={typed} onChange={(e) => setTyped(e.target.value.replace(/[^0-9]/g, ""))} inputMode="numeric" maxLength={8} placeholder={SUGGEST_TEXT.own} aria-label={SUGGEST_TEXT.own} />
          <Button type="submit" variant="brand" size="xl" disabled={!ok || busy}>{SUGGEST_TEXT.show}</Button>
        </form>
        {error && <p role="alert" className="mt-2 text-sm text-danger">{error}</p>}
        {data.budget && <Button variant="ghost" className="mt-2" onClick={() => { setAsking(false); setError(null); }}>Cancel</Button>}
      </Card>
    );
  }

  const people = data.creators.filter((c) => !hidden.includes(c.user_id));
  return (
    <section aria-label={SUGGEST_TEXT.title}>
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="text-lg font-semibold text-content">{SUGGEST_TEXT.title}</h2>
        <Button variant="ghost" onClick={() => setAsking(true)}>{SUGGEST_TEXT.again}</Button>
      </div>
      {people.length ? (
        <ul className="-mx-1 flex snap-x gap-3 overflow-x-auto px-1 pb-3">
          {people.map((c) => (
            <li key={c.user_id} className="relative w-44 shrink-0 snap-start">
              <Card className="flex h-full flex-col p-3 pt-5 text-center">
                <Link href={`/${c.username}`} className="flex min-w-0 flex-1 flex-col items-center">
                  <Avatar name={c.name} src={c.avatar_url} className="size-20 text-2xl" />
                  <span className="mt-3 w-full truncate text-sm font-semibold text-content">{c.name}</span>
                  <span className="w-full truncate text-xs text-content-soft">{whySuggested(c)}</span>
                  <span className="text-xs text-content-muted">{count.format(c.followers)} followers</span>
                  <span className="mt-1 text-sm font-bold text-content">{SUGGEST_TEXT.from(c.price)}</span>
                </Link>
                <ButtonLink href={`/dashboard/requests/new?to=${c.user_id}`} variant="brand" className="mt-3 h-9 w-full" onClick={() => track("suggested_creator_request")}>{SUGGEST_TEXT.request}</ButtonLink>
              </Card>
              <button type="button" onClick={() => void hide(c.user_id)} aria-label={`Do not suggest ${c.name}`} className="absolute right-1 top-1 flex size-9 items-center justify-center rounded-full text-content-muted hover:bg-surface-muted">
                <X className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <div>
          <p className="text-sm font-semibold text-content">{SUGGEST_TEXT.none}</p>
          <p className="text-sm text-content-muted">{SUGGEST_TEXT.noneNote}</p>
          <Button variant="outline" className="mt-3" onClick={() => setAsking(true)}>{SUGGEST_TEXT.again}</Button>
        </div>
      )}
    </section>
  );
}
