"use client";

/**
 * A brand shows us it is real (migration 301), and the card that leads there. The
 * rule and every word are in packages/core/src/business-proof.ts; the app has the
 * same screen (apps/mobile/app/business-verification.tsx).
 */
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowRight, Check, FileText, Globe, Hash, Loader2, MapPin, Store, Upload, type LucideIcon } from "lucide-react";
import {
  BUSINESS_PAPERS, BUSINESS_PRIVACY, BUSINESS_RULE, BUSINESS_WAIT, businessStepText, paperLabel, PROOF_FILE_TYPES, PROOF_KINDS, PROOF_MAX_BYTES, PROOF_TEXT,
  type BusinessCheck, type BusinessPaper, type ProofKind,
} from "@influnet/core";
import { apiFetch } from "@/lib/api-client";
import { artSrc } from "@/lib/campaign-art";
import { cn } from "@/lib/utils";
import { Art } from "@/components/dashboard/campaign/campaign-cards";
import { Button, ButtonLink } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";

const PAGE = "/dashboard/business-check";
const ICON: Record<ProofKind, LucideIcon> = { paper: FileText, gst: Hash, online: Globe, place: MapPin, photo: Store };
type Answer = { check: BusinessCheck };

/** Above every page until the business is verified. Nothing on the page itself. */
export function BusinessCheckCard() {
  const pathname = usePathname();
  const [check, setCheck] = useState<BusinessCheck | null>(null);
  const here = pathname === PAGE;
  useEffect(() => {
    if (here) return;
    void apiFetch<Answer>("/api/business-check").then((res) => { if (res.ok && res.data) setCheck(res.data.check); });
  }, [here]);
  if (here || !check || check.step === "verified") return null;
  const { title, body, button } = businessStepText(check);
  const quiet = check.step === "sent";
  return (
    <div className="px-4 pt-4 sm:px-6 lg:px-8">
      <Link href={PAGE} className={cn("flex items-center gap-4 rounded-3xl px-5 py-4 transition-opacity hover:opacity-95", quiet ? "border border-hairline bg-surface-card text-content" : "bg-content text-white")}>
        <Art src={artSrc(quiet ? "calendar" : check.step === "fix" ? "search" : "badge")} className="size-12 shrink-0" />
        <span className="min-w-0 flex-1">
          <span className="block font-bold">{title}</span>
          <span className="line-clamp-3 text-sm opacity-80">{body}</span>
        </span>
        <span className={cn("hidden shrink-0 items-center gap-1.5 rounded-full px-4 py-2.5 text-sm font-bold sm:flex", quiet ? "bg-surface-subtle" : "bg-brand text-white")}>{button} <ArrowRight className="size-4" /></span>
      </Link>
    </div>
  );
}

const value = (kind: ProofKind, c: BusinessCheck): string | null => {
  const d = c.details;
  if (!c.done[kind]) return null;
  if (kind === "paper") return `${paperLabel(c.paper?.type)} added`;
  if (kind === "gst") return d.gst_number ?? null;
  if (kind === "place") return "Location added";
  if (kind === "photo") return "Photo added";
  return [d.instagram_handle && `@${d.instagram_handle.replace(/^@/, "")}`, d.website?.replace(/^https?:\/\/(www\.)?|\/$/g, "")].filter(Boolean).join(", ") || d.facebook_handle || d.linkedin_handle || null;
};

export function BusinessCheckPage() {
  const [check, setCheck] = useState<BusinessCheck | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [open, setOpen] = useState<ProofKind | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [paper, setPaper] = useState<BusinessPaper | "">("");
  const picker = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    setFailed(null);
    const res = await apiFetch<Answer>("/api/business-check");
    if (res.ok && res.data) setCheck(res.data.check);
    else setFailed(res.error || "Could not load this. Please try again.");
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function run(what: string, job: () => Promise<string | null>) {
    if (busy) return;
    setBusy(what);
    setProblem(null);
    const wrong = await job().catch((e) => (e instanceof Error ? e.message : "Something went wrong. Please try again."));
    setBusy(null);
    if (wrong) setProblem(wrong);
    else setOpen(null);
  }
  async function save(body: object): Promise<string | null> {
    const res = await apiFetch<Answer>("/api/business-check", { method: "POST", body: JSON.stringify(body) });
    if (!res.ok || !res.data) return res.error || "Could not save this. Please try again.";
    setCheck(res.data.check);
    return null;
  }
  async function upload(file: File, kind: "paper" | "photo"): Promise<string | null> {
    if (!(file.type in PROOF_FILE_TYPES)) return "Choose a JPG, PNG, WebP or PDF file.";
    if (file.size > PROOF_MAX_BYTES) return "That file is over 10 MB. Please choose a smaller one.";
    const sign = await apiFetch<{ path: string; upload_url: string }>("/api/business-check/upload", { method: "POST", body: JSON.stringify({ content_type: file.type }) });
    if (!sign.ok || !sign.data) return sign.error || "Could not start the upload.";
    const put = await fetch(sign.data.upload_url, { method: "PUT", headers: { "content-type": file.type }, body: file }).catch(() => null);
    if (!put?.ok) return "The file did not upload. Please try again.";
    return save({ action: "file", kind, path: sign.data.path, ...(kind === "paper" ? { paper_type: paper } : {}) });
  }
  async function here(): Promise<string | null> {
    if (!navigator.geolocation) return "This browser cannot share a location. Paste a maps link instead.";
    const at = await new Promise<GeolocationPosition | GeolocationPositionError>((done) => navigator.geolocation.getCurrentPosition(done, done, { enableHighAccuracy: true, timeout: 20_000, maximumAge: 0 }));
    if (!("coords" in at)) return at.code === 1 ? "You did not allow the location. You can paste a maps link instead." : "We could not find where you are. Try again, or paste a maps link.";
    return save({ action: "place", latitude: at.coords.latitude, longitude: at.coords.longitude, accuracy: at.coords.accuracy });
  }
  const typed = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fields = Object.fromEntries([...new FormData(e.currentTarget)].map(([k, v]) => [k, String(v).trim()]));
    void run("save", () => save("map_location" in fields ? { action: "place", ...fields } : { action: "details", ...fields }));
  };

  if (failed) return <Shell><div role="alert" className="flex flex-col items-start gap-3"><p className="text-lg font-bold">{failed}</p><Button variant="surface" size="xl" onClick={() => void load()}>Try again</Button></div></Shell>;
  if (!check) return <Shell><Skeleton className="h-24 rounded-3xl" /><Skeleton className="h-64 rounded-3xl" /></Shell>;

  const words = businessStepText(check);
  const fresh = check.step === "open" && !check.enough;
  const verified = check.step === "verified";
  const locked = verified || check.step === "sent";
  const oops = problem && <p role="alert" className="text-sm font-semibold text-danger">{problem}</p>;
  const saveButton = <Button type="submit" variant="brand" size="xl" disabled={!!busy} className="self-start">{busy === "save" && <Loader2 className="animate-spin" />} Save</Button>;
  const fileButton = (label: string) => (
    <Button type="button" variant="brand" size="xl" disabled={!!busy || (open === "paper" && !paper)} className="self-start" onClick={() => picker.current?.click()}>
      {busy === "file" ? <Loader2 className="animate-spin" /> : <Upload />} {label}
    </Button>
  );

  const form: Record<ProofKind, ReactNode> = {
    paper: (
      <div className="flex flex-col gap-3">
        <fieldset>
          <legend className="mb-2 text-sm text-content-soft">Which paper do you have? A clear photo or a PDF is enough.</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {BUSINESS_PAPERS.map((p) => (
              <label key={p.key} className="flex cursor-pointer flex-col rounded-2xl border-2 border-hairline bg-surface-card px-4 py-3 has-checked:border-brand has-focus-visible:ring-3 has-focus-visible:ring-[var(--brand-ring)]">
                <input type="radio" name="paper" className="sr-only" checked={paper === p.key} onChange={() => setPaper(p.key)} />
                <span className="font-bold">{p.label}</span><span className="text-sm text-content-muted">{p.hint}</span>
              </label>
            ))}
          </div>
        </fieldset>
        {fileButton("Choose the file")}
      </div>
    ),
    gst: (
      <form onSubmit={typed} className="flex flex-col gap-3">
        <label className="text-sm font-bold" htmlFor="bc-gst">GST number</label>
        <Input id="bc-gst" name="gst_number" defaultValue={check.details.gst_number ?? ""} placeholder="22AAAAA0000A1Z5" maxLength={15} className="text-base uppercase placeholder:normal-case" autoComplete="off" />
        {saveButton}
      </form>
    ),
    online: (
      <form onSubmit={typed} className="flex flex-col gap-3">
        <p className="text-sm text-content-soft">One of these is enough.</p>
        <label className="text-sm font-bold" htmlFor="bc-ig">Instagram</label>
        <Input id="bc-ig" name="instagram_handle" defaultValue={check.details.instagram_handle ?? ""} placeholder="@yourbusiness or a link" className="text-base" autoCapitalize="none" />
        <label className="text-sm font-bold" htmlFor="bc-web">Website</label>
        <Input id="bc-web" name="website" defaultValue={check.details.website ?? ""} placeholder="yourcompany.com" className="text-base" autoCapitalize="none" />
        {saveButton}
      </form>
    ),
    place: (
      <div className="flex flex-col gap-4">
        <p className="text-sm text-content-soft">Do this while you are at your office or shop. We save one pin, once. We never follow you.</p>
        <Button type="button" variant="brand" size="xl" disabled={!!busy} className="self-start" onClick={() => void run("place", here)}>{busy === "place" ? <Loader2 className="animate-spin" /> : <MapPin />} Use where I am now</Button>
        <form onSubmit={typed} className="flex flex-col gap-3">
          <label className="text-sm font-bold" htmlFor="bc-map">Or paste a maps link</label>
          <Input id="bc-map" name="map_location" required defaultValue={check.place?.map_location ?? ""} placeholder="From Google Maps, press Share" className="text-base" autoCapitalize="none" />
          <Button type="submit" variant="surface" size="xl" disabled={!!busy} className="self-start">{busy === "save" && <Loader2 className="animate-spin" />} Save the link</Button>
        </form>
      </div>
    ),
    photo: (
      <div className="flex flex-col gap-3">
        <p className="text-sm text-content-soft">Take it in daylight, with the name of your business easy to read. An office door or a counter is fine too.</p>
        {fileButton("Choose the photo")}
      </div>
    ),
  };

  const row = (k: ProofKind) => {
    const Icon = ICON[k];
    const has = value(k, check);
    const redo = check.step === "fix" && check.fix_kinds.includes(k);
    return (
      <li key={k} className={cn("rounded-3xl border-2 bg-surface-subtle", redo ? "border-warn" : "border-transparent")}>
        <button type="button" disabled={locked} aria-expanded={locked ? undefined : open === k} onClick={() => { setProblem(null); setPaper(check.paper?.type ?? ""); setOpen(open === k ? null : k); }} className="flex min-h-18 w-full items-center gap-4 rounded-3xl px-4 py-3 text-left focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-[var(--brand-ring)]">
          <span className={cn("grid size-11 shrink-0 place-items-center rounded-full", has && !redo ? "bg-ok-soft text-ok" : "bg-surface-card")}>{has && !redo ? <Check className="size-5" strokeWidth={3} /> : <Icon className="size-5" />}</span>
          <span className="min-w-0 flex-1"><span className="block font-bold">{PROOF_TEXT[k].label}</span><span className="block truncate text-sm text-content-soft">{redo ? "Please send this again" : has ?? PROOF_TEXT[k].hint}</span></span>
          {!locked && <span className="text-sm font-bold text-brand-strong">{open === k ? "Close" : has ? "Change" : "Add"}</span>}
        </button>
        {open === k && !locked && <div className="flex flex-col gap-3 px-4 pb-5 pt-2">{form[k]}{oops}</div>}
      </li>
    );
  };
  const given = PROOF_KINDS.filter((k) => check.done[k]);

  return (
    <Shell>
      <header className="flex items-center gap-4">
        <div className="min-w-0 flex-1">
          <h1 className="text-balance text-3xl font-extrabold tracking-tight">{fresh ? "Show us your business is real" : words.title}</h1>
          <p className="mt-2 text-content-soft">{fresh ? `${BUSINESS_RULE} ${BUSINESS_WAIT}` : words.body}</p>
        </div>
        <Art src={artSrc(verified ? "badge" : check.step === "sent" ? "calendar" : check.step === "open" ? "briefcase" : "search")} className="size-20 shrink-0 sm:size-28" />
      </header>

      <input
        ref={picker} type="file" className="hidden" accept={Object.keys(PROOF_FILE_TYPES).filter((x) => open === "paper" || x !== "application/pdf").join(",")}
        onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; if (file && (open === "paper" || open === "photo")) void run("file", () => upload(file, open)); }}
      />
      {locked ? (
        given.length > 0 && <section><h2 className="mb-3 text-sm font-bold text-content-muted">What we have from you</h2><ul className="flex flex-col gap-3">{given.map(row)}</ul></section>
      ) : (
        <>
          <section><h2 className="mb-3 text-sm font-bold text-content-muted">This one alone is enough</h2><ul>{row("paper")}</ul></section>
          <section>
            <h2 className="mb-3 text-sm font-bold text-content-muted">Or any two of these</h2>
            <ul className="flex flex-col gap-3">{(["gst", "online", "place", "photo"] as const).map(row)}</ul>
            {check.email && <p className="mt-3 text-sm text-content-soft">Your company email is confirmed, so it counts as one.</p>}
          </section>
        </>
      )}
      {!verified && <p className="text-sm text-content-muted">{BUSINESS_PRIVACY}</p>}

      <footer className="flex flex-wrap items-center gap-3">
        {!open && oops}
        {verified ? <ButtonLink href="/dashboard/campaigns/new" variant="brand" size="xl">{words.button}</ButtonLink>
          : check.step === "sent" ? (
            <>
              <ButtonLink href="/dashboard/find-creator" variant="brand" size="xl">Find creators</ButtonLink>
              <Button variant="surface" size="xl" disabled={!!busy} onClick={() => void run("back", () => save({ action: "take_back" }))}>Change something</Button>
            </>
          ) : (
            <Button variant="brand" size="xl" disabled={!check.enough || !!busy} onClick={() => void run("send", () => save({ action: "send" }))}>
              {busy === "send" && <Loader2 className="animate-spin" />} {check.enough ? "Send for checking" : check.more === 1 ? "1 more needed" : "Add a paper or 2 details"}
            </Button>
          )}
      </footer>
    </Shell>
  );
}

const Shell = ({ children }: { children: ReactNode }) => <div className="min-h-full bg-surface-card text-content"><div className="mx-auto flex max-w-2xl flex-col gap-8 p-4 pb-16 pt-8 sm:p-6 sm:pt-10">{children}</div></div>;
