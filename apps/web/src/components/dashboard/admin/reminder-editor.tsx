"use client";

/** One reminder: its words, how it looks on a phone, its switch, and a test send. */
import { useEffect, useState } from "react";
import { Plus, Trash2, X } from "lucide-react";
import { nudgePlaceholders, nudgeText, nudgeWordsProblem, NUDGE_TITLE_MAX, type NudgeLine, type NudgeMessage, type NudgeWords } from "@influnet/core";
import { Badge, Button, Input } from "@/components/dashboard/admin/kit";
import { Labeled, Select } from "@/components/dashboard/admin/form";
import { Textarea } from "@/components/ui/input";

export interface TestAccount { id: string; name: string | null; creator: boolean; reach: string }
type Reply = { ok: boolean; text: string };
type Set = "one" | "many";

const AUDIENCE = { creator: "Creators", brand: "Brands", both: "Creators and brands" } as const;
const copy = (w: NudgeWords): { one: NudgeLine[]; many: NudgeLine[] } => ({ one: [...w.one], many: [...(w.many ?? [])] });

export function ReminderEditor({ message: m, words, tests, canManage, save, test, onClose }: {
  message: NudgeMessage;
  words: NudgeWords | null;
  tests: TestAccount[];
  canManage: boolean;
  save: (words: NudgeWords | null) => Promise<Reply>;
  test: (userId: string, version: number) => Promise<Reply>;
  onClose: () => void;
}) {
  const [lines, setLines] = useState(() => copy(words ?? m.words));
  const [at, setAt] = useState<[Set, number]>(["one", 0]);
  const [who, setWho] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Reply | null>(null);
  const current: NudgeWords = { one: lines.one, ...(m.words.many ? { many: lines.many } : {}) };
  const changed = JSON.stringify(copy(current)) !== JSON.stringify(copy(words ?? m.words));
  const problem = changed ? nudgeWordsProblem(m.key, current) : null;
  const sample = { ...m.sample, ...(at[0] === "many" ? { count: 3 } : {}) };
  const seen = nudgeText(m.key, at[1], sample, current.one.length ? current : m.words)!;
  const people = tests.filter((t) => m.audience === "both" || (m.audience === "creator") === t.creator);
  const holes = nudgePlaceholders(m.key);

  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape" && !busy) onClose(); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [busy, onClose]);

  const run = async (work: () => Promise<Reply>) => {
    setBusy(true);
    setNote(null);
    setNote(await work());
    setBusy(false);
  };
  const edit = (set: Set, i: number, part: 0 | 1, value: string) => {
    setAt([set, i]);
    setLines((l) => ({ ...l, [set]: l[set].map((x, k) => (k === i ? (part === 0 ? [value, x[1]] : [x[0], value]) : x)) }));
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-end justify-center bg-content/35 sm:items-center sm:p-4" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy && !changed) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby="reminder-title" className="flex max-h-[92vh] w-full flex-col overflow-hidden rounded-t-3xl border border-hairline bg-surface-card shadow-[var(--shadow-pop)] sm:max-w-2xl sm:rounded-3xl">
        <div className="flex items-start justify-between gap-3 border-b border-hairline px-5 py-4">
          <div className="min-w-0">
            <h2 id="reminder-title" className="text-base font-semibold text-content">{m.name}</h2>
            <p className="text-sm text-content-soft">{AUDIENCE[m.audience]}{words ? ", your own words" : ""}</p>
          </div>
          <button type="button" autoFocus onClick={onClose} disabled={busy} aria-label="Close" className="rounded-full p-2 text-content-muted hover:bg-surface-muted hover:text-content disabled:opacity-40"><X className="size-5" /></button>
        </div>

        <div className="flex flex-col gap-6 overflow-y-auto px-5 py-5 text-sm">
          <div className="rounded-2xl bg-surface-muted p-4 sm:p-6">
            <div className="mx-auto max-w-sm rounded-2xl border border-hairline bg-surface-card px-4 py-3 shadow-[var(--shadow-card)]">
              <p className="flex items-center gap-1.5 text-xs text-content-muted">{/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/phone-preview/app-icon.webp" alt="" className="size-4 rounded" />Influnet</p>
              <p className="mt-1 break-words font-semibold text-content">{seen.title}</p>
              <p className="break-words text-content-soft">{seen.body}</p>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/inzu/${m.pose}.jpg`} alt="Inzu" width={1024} height={512} className="mt-2 h-auto w-full rounded-xl" />
            </div>
            <p className="mt-3 text-center text-xs text-content-soft">How it looks, with example details. A title is cut after {NUDGE_TITLE_MAX} characters. Android shows the picture, an iPhone shows the text only.</p>
          </div>

          <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
            {([["Who gets it", m.who], ["When it stops", m.stops], ["A tap opens", m.opens], ["It worked when", `${m.goal}.`]] as const).map(([k, v]) => (
              <div key={k}><dt className="text-xs font-semibold text-content-muted">{k}</dt><dd className="text-content">{v}</dd></div>
            ))}
          </dl>

          {(["one", "many"] as const).filter((set) => set === "one" || m.words.many).map((set) => (
            <section key={set} className="flex flex-col gap-3">
              <h3 className="font-semibold text-content">{m.words.many ? (set === "one" ? "When it is about one" : "When there are several") : "Versions, sent in turn"}</h3>
              {lines[set].map(([title, body], i) => (
                <div key={i} className={`rounded-xl border p-3 ${at[0] === set && at[1] === i ? "border-brand" : "border-hairline"}`} onFocus={() => setAt([set, i])}>
                  <div className="flex items-end gap-2">
                    <Labeled label={`Title ${i + 1}`} className="flex-1"><Input value={title} disabled={!canManage} onChange={(e) => edit(set, i, 0, e.target.value)} /></Labeled>
                    {canManage && lines[set].length > 1 && (
                      <Button variant="ghost" size="lg" aria-label={`Remove version ${i + 1}`} onClick={() => { setAt([set, 0]); setLines((l) => ({ ...l, [set]: l[set].filter((_, k) => k !== i) })); }}><Trash2 /></Button>
                    )}
                  </div>
                  <Labeled label="Text" className="mt-2"><Textarea rows={2} value={body} disabled={!canManage} onChange={(e) => edit(set, i, 1, e.target.value)} /></Labeled>
                </div>
              ))}
              {canManage && lines[set].length < 8 && (
                <div><Button variant="surface" size="lg" onClick={() => { setAt([set, lines[set].length]); setLines((l) => ({ ...l, [set]: [...l[set], ["", ""]] })); }}><Plus /> Add a version</Button></div>
              )}
            </section>
          ))}
          {holes.length > 0 && <p className="text-content-soft">You can use {holes.map((h, i) => <span key={h}>{i > 0 && ", "}<code className="rounded bg-surface-muted px-1 py-0.5 text-content">{`{${h}}`}</code></span>)}. We fill in their own details.</p>}

          {canManage && (
            <section className="flex flex-col gap-2 border-t border-hairline pt-5">
              <h3 className="font-semibold text-content">Send it to a test account</h3>
              {people.length === 0 ? (
                <p className="text-content-soft">There is no test account of this kind. Mark one under Users first.</p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  <div className="min-w-48 flex-1"><Select all="Pick a test account" aria-label="Test account" value={who} onChange={setWho} options={Object.fromEntries(people.map((p) => [p.id, `${p.name || "No name"}${p.reach === "on" ? "" : ", phone not reachable"}`]))} /></div>
                  <Button variant="surface" size="lg" disabled={!who || busy || changed} onClick={() => void run(() => test(who, at[1]))}>Send version {at[1] + 1}</Button>
                </div>
              )}
              {changed && people.length > 0 && <p className="text-content-soft">Save your words first, then test them.</p>}
            </section>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-hairline px-5 py-4">
          <p role="status" className={`min-w-0 flex-1 text-sm ${problem || (note && !note.ok) ? "font-semibold text-danger" : "text-content-soft"}`}>{problem ?? note?.text ?? ""}</p>
          {words && !changed && canManage && <Button variant="ghost" size="lg" disabled={busy} onClick={() => void run(async () => { const r = await save(null); if (r.ok) setLines(copy(m.words)); return r; })}>Use the built-in words</Button>}
          {canManage && changed && <Button variant="surface" size="lg" disabled={busy} onClick={() => setLines(copy(words ?? m.words))}>Undo</Button>}
          {canManage && <Button variant="brand" size="lg" disabled={busy || !changed || !!problem} onClick={() => void run(() => save(current))}>Save words</Button>}
          {!canManage && <Badge variant="neutral">You can look, not change</Badge>}
        </div>
      </div>
    </div>
  );
}
