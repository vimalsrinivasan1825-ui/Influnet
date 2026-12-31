"use client";

/**
 * Every screen of the first collab, as creators see it, with its words and pictures
 * next to it. The phone is the app itself (/m/first-collab/preview) with made-up
 * data, so it can never drift from the real thing. Nothing reaches creators before
 * Publish, and an older version can be published again.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowLeft, ImageUp, RotateCcw, Smartphone } from "lucide-react";
import {
  COLLAB_ART, COLLAB_SCREENS, COLLAB_TEXT, COLLAB_TEXT_KEYS, COLLAB_VARS, collabSay, collabTextProblem,
  type CollabArtKey, type CollabCopy, type CollabScreenKey, type CollabTextDef, type CollabTextKey, type FirstCollabTerms,
} from "@influnet/core";
import { AdminPage, Button, ago, dateTime } from "@/components/dashboard/admin/kit";
import { SegmentedTabs } from "@/components/ui/tabs";
import { apiFetch } from "@/lib/api-client";
import { shrinkKeepingClear } from "@/lib/broadcast-image";
import { COLLAB_SITUATIONS, sampleState } from "@/lib/collab-sample";
import { useAdminAccess } from "@/lib/hooks/use-admin-tier";
import { cn } from "@/lib/utils";

interface Version extends CollabCopy { version: number; note: string | null; created_at: string; by_name: string | null }
const NONE: CollabCopy = { text: {}, art: {} };
const def = (k: CollabTextKey): CollabTextDef => COLLAB_TEXT[k];
const same = (a: CollabCopy, b: CollabCopy) => {
  const flat = (c: CollabCopy) => JSON.stringify([Object.entries(c.text).sort(), Object.entries(c.art).sort()]);
  return flat(a) === flat(b);
};

export default function CollabScreensPage() {
  const { access } = useAdminAccess();
  const canEdit = access?.tier === "super" || access?.permissions?.first_collab === "manage";
  const [history, setHistory] = useState<Version[] | null>(null);
  const [terms, setTerms] = useState<FirstCollabTerms | null>(null);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<CollabCopy>(NONE);
  const [note, setNote] = useState("");
  const [screen, setScreen] = useState<CollabScreenKey>("request");
  const [picked, setPicked] = useState<Partial<Record<CollabScreenKey, string>>>({});
  const [lit, setLit] = useState<CollabTextKey | null>(null);

  const load = useCallback(async () => {
    const res = await apiFetch<{ history: Version[]; terms: FirstCollabTerms }>("/api/admin/first-collab/screens");
    if (!res.ok || !res.data) return setError(res.error || "Could not load the screens");
    setError("");
    setHistory(res.data.history);
    setTerms(res.data.terms);
    const live = res.data.history[0];
    setDraft(live ? { text: live.text, art: live.art } : NONE);
  }, []);
  useEffect(() => void load(), [load]);

  const live = history?.[0];
  const liveCopy = useMemo<CollabCopy>(() => (live ? { text: live.text, art: live.art } : NONE), [live]);
  const changed = !!history && !same(draft, liveCopy);
  const problems = COLLAB_TEXT_KEYS.filter((k) => draft.text[k] !== undefined && collabTextProblem(k, draft.text[k]!));

  useEffect(() => {
    if (!changed) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [changed]);

  const situations = COLLAB_SITUATIONS[screen];
  const situation = picked[screen] ?? situations?.[0]?.key ?? "";
  const state = useMemo(() => {
    if (!terms) return null;
    // A text with a problem is not shown, exactly as the app would do.
    const text = Object.fromEntries(Object.entries(draft.text).filter(([k, v]) => !collabTextProblem(k as CollabTextKey, v)));
    return sampleState(screen, situation, terms, { text, art: draft.art });
  }, [terms, draft, screen, situation]);

  const type = (key: CollabTextKey, value: string) =>
    setDraft((d) => {
      const text = { ...d.text };
      if (value === def(key).text) delete text[key];
      else text[key] = value;
      return { ...d, text };
    });
  const setArt = (key: CollabArtKey, url: string | null) =>
    setDraft((d) => {
      const art = { ...d.art };
      if (url) art[key] = url;
      else delete art[key];
      return { ...d, art };
    });

  /** A text was tapped on the phone: go to its box. */
  const tapped = useCallback((said: string) => {
    if (!state || !said) return;
    const mine = COLLAB_TEXT_KEYS.filter((k) => def(k).screen === screen);
    const all = [...mine, ...COLLAB_TEXT_KEYS.filter((k) => def(k).screen !== screen)];
    const who = state.collab ?? { followers: state.locked?.followers ?? 0 };
    const hit = all.find((k) => collabSay(state.terms, k, who) === said) ?? mine.find((k) => { const s = collabSay(state.terms, k, who); return s.length > 12 && said.includes(s); });
    if (!hit) return;
    if (def(hit).screen !== screen) setScreen(def(hit).screen);
    setLit(hit);
  }, [state, screen]);
  useEffect(() => {
    if (!lit) return;
    const box = document.getElementById(`text-${lit}`);
    box?.scrollIntoView({ block: "center", behavior: "smooth" });
    box?.focus({ preventScroll: true });
  }, [lit, screen]);

  const publish = async () => {
    setBusy(true);
    const res = await apiFetch<{ version: number }>("/api/admin/first-collab/screens", { method: "POST", body: JSON.stringify({ base: live?.version ?? 0, ...draft, note: note.trim() || undefined }) });
    setBusy(false);
    if (!res.ok) return setMsg(res.error || "Could not publish that");
    setNote("");
    setMsg("Published. Creators see it within a minute, the next time they open the collab.");
    void load();
  };

  const at = COLLAB_SCREENS.find((s) => s.key === screen)!;
  const edits = (key: CollabScreenKey) => COLLAB_TEXT_KEYS.filter((k) => def(k).screen === key && draft.text[k] !== undefined).length + (Object.keys(COLLAB_ART) as CollabArtKey[]).filter((k) => COLLAB_ART[k].screen === key && draft.art[k]).length;

  return (
    <AdminPage eyebrow="First collab" title="Screens" subtitle="What creators see, and the words and pictures on it" icon={<Smartphone />} error={error}
      actions={<Link href="/dashboard/admin/first-collab" className="inline-flex items-center gap-1.5 text-sm font-semibold text-content-soft hover:text-content"><ArrowLeft className="size-4" />Creators and reminders</Link>}>
      {msg && (
        <p role="status" className="fixed inset-x-4 bottom-24 z-50 mx-auto flex max-w-xl items-start justify-between gap-4 rounded-lg bg-content px-4 py-3 text-sm font-semibold text-surface-card shadow-lg">
          {msg}<button type="button" className="shrink-0 underline underline-offset-4" onClick={() => setMsg("")}>Close</button>
        </p>
      )}

      <div className="flex items-center gap-4 rounded-2xl border border-hairline bg-surface-card p-4 sm:p-5">
        <Image src="/influet_logo.png" alt="Influnet" width={48} height={48} className="size-12 shrink-0 object-contain" />
        <div className="min-w-0 flex-1 text-sm">
          <p className="font-semibold text-content">{!history ? "Loading…" : live ? `Version ${live.version} is live` : "Creators see the original words"}</p>
          <p className="text-content-soft">{live ? `Published ${ago(live.created_at)}${live.by_name ? ` by ${live.by_name}` : ""}.` : "Nothing has been changed yet."} Phones that have not updated the app yet keep the original words.</p>
        </div>
      </div>

      <nav aria-label="Screens" className="flex gap-2 overflow-x-auto pb-1 lg:flex-wrap lg:overflow-visible">
        {COLLAB_SCREENS.map((s, i) => (
          <button key={s.key} type="button" aria-current={s.key === screen} onClick={() => { setScreen(s.key); setLit(null); }}
            className={cn("min-w-36 shrink-0 rounded-xl border px-3 py-2.5 text-left transition-colors", s.key === screen ? "border-brand bg-brand-soft" : "border-hairline bg-surface-card hover:border-content-muted")}>
            <span className="flex items-center justify-between gap-2 text-sm font-semibold text-content">{i + 1}. {s.title}{edits(s.key) > 0 && <span title="Changed from the original" className="rounded-full bg-brand px-1.5 text-[0.6875rem] font-bold text-white">{edits(s.key)}</span>}</span>
            <span className="block text-xs text-content-muted">{s.note}</span>
          </button>
        ))}
      </nav>

      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-6 lg:grid-cols-[auto_minmax(0,1fr)]">
        <div className="flex flex-col items-center gap-3 lg:sticky lg:top-4">
          {situations && <SegmentedTabs size="sm" value={situation} onValueChange={(v) => setPicked((p) => ({ ...p, [screen]: v }))} tabs={situations.map((s) => ({ value: s.key, label: s.label }))} />}
          <Phone show={state && { screen, state, name: "Maya" }} onTap={tapped} />
          <p className="max-w-72 text-center text-xs text-content-muted">This is the real app with a made-up creator. Tap a text on it to edit that text.</p>
        </div>

        <section aria-label={at.title} className="flex min-w-0 flex-col gap-3">
          {(Object.keys(COLLAB_ART) as CollabArtKey[]).filter((k) => COLLAB_ART[k].screen === screen).map((k) => (
            <Picture key={k} label={COLLAB_ART[k].label} url={draft.art[k]} canEdit={canEdit} onChange={(url) => setArt(k, url)} onError={setMsg} />
          ))}
          {COLLAB_TEXT_KEYS.filter((k) => def(k).screen === screen).map((k) => (
            <TextBox key={k} id={k} value={draft.text[k] ?? def(k).text} edited={draft.text[k] !== undefined} lit={lit === k} canEdit={canEdit} onChange={(v) => type(k, v)} />
          ))}
        </section>
      </div>

      {history && history.length > 1 && (
        <section className="rounded-2xl border border-hairline bg-surface-card p-4 sm:p-5">
          <h2 className="text-sm font-semibold text-content">Earlier versions</h2>
          <ul className="mt-2 divide-y divide-hairline">
            {history.slice(1).map((v) => (
              <li key={v.version} className="flex flex-wrap items-center gap-3 py-2.5 text-sm">
                <span className="min-w-0 flex-1 text-content"><b>Version {v.version}</b> <span className="text-content-soft">{dateTime(v.created_at)}{v.by_name ? `, ${v.by_name}` : ""}{v.note ? `. ${v.note}` : ""}</span></span>
                {canEdit && <Button size="sm" variant="surface" onClick={() => { setDraft({ text: v.text, art: v.art }); setMsg(`Version ${v.version} is in the editor. Publish to make it live.`); }}>Bring back</Button>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {canEdit && changed && (
        <div className="sticky bottom-0 z-40 -mx-1 flex flex-wrap items-center gap-3 rounded-2xl border border-hairline bg-surface-card p-3 shadow-lg">
          <p className="min-w-0 flex-1 text-sm font-semibold text-content">{problems.length ? <button type="button" className="text-left text-danger underline underline-offset-4" onClick={() => { setScreen(def(problems[0]!).screen); setLit(problems[0]!); }}>{problems.length === 1 ? "1 text needs a fix" : `${problems.length} texts need a fix`}</button> : "Not published yet"}</p>
          <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="What changed? (optional)" aria-label="What changed" className="h-10 min-w-48 flex-1 rounded-lg border border-hairline bg-surface-card px-3 text-sm text-content outline-none focus:border-brand" />
          <Button variant="surface" size="lg" disabled={busy} onClick={() => setDraft(liveCopy)}>Discard</Button>
          <Button variant="brand" size="lg" disabled={busy || problems.length > 0} onClick={() => void publish()}>{busy ? "Publishing…" : "Publish to creators"}</Button>
        </div>
      )}
    </AdminPage>
  );
}

function Phone({ show, onTap }: { show: { screen: CollabScreenKey; state: ReturnType<typeof sampleState>; name: string } | null; onTap: (text: string) => void }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [ready, setReady] = useState(false);
  const [late, setLate] = useState(false);

  useEffect(() => {
    const listen = (e: MessageEvent) => {
      if (e.origin !== window.location.origin || e.source !== frame.current?.contentWindow) return;
      if (e.data?.type === "collab-ready") setReady(true);
      if (e.data?.type === "collab-tap") onTap(String(e.data.text ?? ""));
    };
    window.addEventListener("message", listen);
    return () => window.removeEventListener("message", listen);
  }, [onTap]);
  useEffect(() => {
    if (ready) return;
    const timer = setTimeout(() => setLate(true), 20_000);
    return () => clearTimeout(timer);
  }, [ready]);
  useEffect(() => {
    if (ready && show) frame.current?.contentWindow?.postMessage({ type: "collab-preview", show }, window.location.origin);
  }, [ready, show]);

  return (
    <div className="relative w-full max-w-[395px] overflow-hidden rounded-[2.75rem] bg-white shadow-xl lg:w-[395px]" style={{ height: 760, border: "10px solid #17171b" }}>
      <iframe ref={frame} title="The app, with a made-up creator" src="/m/first-collab/preview" className="size-full" />
      {!ready && (
        <p className="absolute inset-0 flex items-center justify-center bg-white p-8 text-center text-sm text-[#6b6b76]">
          {late ? "The app preview is not available on this server. You can still edit the words." : "Opening the app…"}
        </p>
      )}
    </div>
  );
}

function TextBox({ id, value, edited, lit, canEdit, onChange }: { id: CollabTextKey; value: string; edited: boolean; lit: boolean; canEdit: boolean; onChange: (v: string) => void }) {
  const d = def(id);
  const problem = collabTextProblem(id, value);
  const names = [...new Set([...d.text.matchAll(/\{([a-z_]+)\}/g)].map((m) => m[1] as keyof typeof COLLAB_VARS))];
  const box = "w-full rounded-lg border bg-surface-card px-3 py-2 text-sm text-content outline-none focus:border-brand disabled:opacity-70";
  return (
    <div className={cn("rounded-xl border bg-surface-card p-3.5 transition-colors", lit ? "border-brand ring-2 ring-brand/20" : "border-hairline")}>
      <div className="mb-1.5 flex items-center justify-between gap-3">
        <label htmlFor={`text-${id}`} className="text-xs font-semibold text-content-soft">{d.label}</label>
        {edited && canEdit && <button type="button" onClick={() => onChange(d.text)} className="inline-flex items-center gap-1 text-xs font-semibold text-brand"><RotateCcw className="size-3" />Original</button>}
      </div>
      <textarea id={`text-${id}`} value={value} rows={d.max > 60 ? 2 : 1} disabled={!canEdit} aria-invalid={!!problem} onChange={(e) => onChange(e.target.value.replace(/\n/g, " "))}
        className={cn(box, "resize-none [field-sizing:content]", problem ? "border-danger" : "border-hairline")} />
      <div className="mt-1 flex flex-wrap items-start justify-between gap-x-4 gap-y-1 text-xs">
        <span className={problem ? "font-semibold text-danger" : "text-content-muted"}>
          {problem ?? (!value.trim() ? "Empty: the original words are shown" : names.map((n) => `{${n}} is ${COLLAB_VARS[n]}`).join(", "))}
        </span>
        <span className={cn("tabular-nums", value.trim().length > d.max ? "font-semibold text-danger" : "text-content-muted")}>{value.trim().length}/{d.max}</span>
      </div>
    </div>
  );
}

function Picture({ label, url, canEdit, onChange, onError }: { label: string; url?: string; canEdit: boolean; onChange: (url: string | null) => void; onError: (m: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const pick = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      const small = await shrinkKeepingClear(file);
      const res = await apiFetch<{ url: string }>("/api/admin/first-collab/screens/image", { method: "POST", body: small, headers: { "Content-Type": small.type } });
      if (!res.ok || !res.data) throw new Error(res.error || "Could not upload this picture");
      onChange(res.data.url);
    } catch (e) {
      onError(e instanceof Error ? e.message : "Could not upload this picture");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  };
  return (
    <div className="flex items-center gap-4 rounded-xl border border-hairline bg-surface-card p-3.5">
      <span className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-surface-muted text-content-muted">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {url ? <img src={url} alt="" className="size-full object-contain" /> : <ImageUp className="size-5" />}
      </span>
      <div className="min-w-0 flex-1 text-sm">
        <p className="font-semibold text-content">{label}</p>
        <p className="text-xs text-content-muted">{url ? "Your own picture" : "The original picture"}. A square PNG without a background looks best.</p>
      </div>
      {canEdit && (
        <div className="flex shrink-0 flex-wrap justify-end gap-2">
          {url && <Button size="sm" variant="surface" onClick={() => onChange(null)}>Original</Button>}
          <Button size="sm" variant="surface" disabled={busy} onClick={() => input.current?.click()}>{busy ? "Uploading…" : "Change"}</Button>
          <input ref={input} type="file" accept="image/png,image/webp,image/jpeg" className="hidden" onChange={(e) => void pick(e.target.files?.[0])} />
        </div>
      )}
    </div>
  );
}
