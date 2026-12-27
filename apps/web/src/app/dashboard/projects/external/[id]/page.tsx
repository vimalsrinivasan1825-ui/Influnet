'use client';

/**
 * One external project (migration 213): the money, what is left to do, and what
 * was paid or noted, with one Add button for all three.
 */
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { ArrowLeft, Check, Plus, X } from 'lucide-react';
import { apiFetch } from '@/lib/api-client';
import { inr, type ExternalProject, type ProjectEntry, type ProjectTotals } from '@/lib/external-projects';
import { shortDay } from '@/lib/project-view';
import { cn } from '@/lib/utils';
import { Button, ButtonLink } from '@/components/ui/button';
import { Input, Textarea } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Dialog } from '@/components/dashboard/project/dialog';
import { ExternalForm } from '@/components/dashboard/project/external-form';
import { MenuItem, MoreMenu } from '@/components/dashboard/project/more-menu';
import { FieldLabel, WideButton } from '@/components/dashboard/project/project-job';
import { MomentArtImage } from '@/components/dashboard/project/project-now';

interface Detail { project: ExternalProject; entries: ProjectEntry[]; totals: ProjectTotals }

/** Older projects kept "deliverables" with five states; here they are to-dos that are done or not. */
const isDone = (e: ProjectEntry) => (e.kind === 'deliverable' ? e.status === 'posted' || e.status === 'approved' : e.done);

export default function ExternalProjectPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [data, setData] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<'add' | 'edit' | 'delete' | null>(null);
  const [removing, setRemoving] = useState<ProjectEntry | null>(null);
  const url = `/api/personal-projects/${id}`;

  const load = useCallback(async () => {
    const res = await apiFetch<Detail>(url);
    if (res.ok && res.data) { setData(res.data); setError(null); }
    else setError(res.status === 404 ? 'This project does not exist, or it is not yours.' : res.error || 'Could not load this project.');
  }, [url]);
   
  useEffect(() => { void load(); }, [load]);

  /** Resolves to what went wrong, or null. */
  async function send(path: string, method: 'POST' | 'PATCH' | 'DELETE', body?: unknown): Promise<string | null> {
    const res = await apiFetch(`${url}${path}`, { method, body: body ? JSON.stringify(body) : undefined });
    return res.ok ? null : res.error || 'Could not save this.';
  }
  async function sendAndLoad(path: string, method: 'PATCH' | 'DELETE', body?: unknown) {
    const problem = await send(path, method, body);
    if (problem) toast.error(problem);
    void load();
  }

  if (!data) {
    return (
      <div className="mx-auto flex max-w-3xl flex-col gap-5 p-4 sm:p-6">
        {error ? (
          <div className="flex flex-col items-start gap-4 py-10">
            <h1 className="text-2xl font-extrabold">{error}</h1>
            <div className="flex gap-2"><Button variant="brand" size="xl" onClick={() => void load()}>Try again</Button><ButtonLink variant="surface" size="xl" href="/dashboard/projects/external">All external projects</ButtonLink></div>
          </div>
        ) : <><Skeleton className="h-12 w-60" /><Skeleton className="h-40 rounded-[30px]" /></>}
      </div>
    );
  }

  const { project: p, entries, totals: { received } } = data;
  const todos = entries.filter((e) => e.kind === 'task' || e.kind === 'deliverable');
  const log = entries.filter((e) => e.kind === 'payment' || e.kind === 'note').reverse();
  const left = p.budget != null ? Math.max(0, p.budget - received) : null;
  const closed = p.status === 'completed' || p.status === 'cancelled';

  const tick = (e: ProjectEntry) => {
    const patch: Partial<ProjectEntry> = e.kind === 'deliverable' ? { status: isDone(e) ? 'todo' : 'posted' } : { done: !e.done };
    setData((d) => d && { ...d, entries: d.entries.map((x) => (x.id === e.id ? { ...x, ...patch } : x)) });
    void sendAndLoad(`/entries/${e.id}`, 'PATCH', patch);
  };
  const remove = (e: ProjectEntry, what: string) => (
    <button type="button" onClick={() => setRemoving(e)} aria-label={`Delete ${what}`} className="grid size-11 shrink-0 place-items-center rounded-full text-content-muted hover:bg-surface-muted hover:text-danger"><X className="size-4.5" /></button>
  );

  return (
    <div className="min-h-full bg-surface-card">
      <div className="mx-auto flex max-w-3xl flex-col gap-6 p-4 pb-16 sm:p-6">
        <header className="flex items-center gap-3">
          <Link href="/dashboard/projects/external" aria-label="All external projects" className="grid size-11 shrink-0 place-items-center rounded-full bg-surface-subtle hover:bg-hairline"><ArrowLeft className="size-5" /></Link>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-xl font-extrabold tracking-tight">{p.title}</h1>
            <p className="truncate text-sm font-medium text-content-soft">{[p.customer_name || 'No customer named', p.due_date ? `due ${shortDay(p.due_date)}` : null].filter(Boolean).join(', ')}</p>
          </div>
          <Button size="xl" aria-label="Add" className="h-11 rounded-full bg-content px-3.5 text-base font-bold! text-white hover:bg-content/90 sm:px-4" onClick={() => setOpen('add')}><Plus /> <span className="hidden sm:inline">Add</span></Button>
          <MoreMenu>
            <MenuItem onClick={() => setOpen('edit')}>Edit details</MenuItem>
            <MenuItem onClick={() => void sendAndLoad('', 'PATCH', { status: closed ? 'active' : 'completed' })}>{closed ? 'Open it again' : 'Mark as finished'}</MenuItem>
            <MenuItem danger onClick={() => setOpen('delete')}>Delete this project</MenuItem>
          </MoreMenu>
        </header>

        <section aria-label="Money" className="relative flex flex-col gap-4 overflow-hidden rounded-[30px] bg-linear-120 from-[#0d5c37] to-[#0f7a4c] p-6 text-white">
          <MomentArtImage art="money" className="absolute right-4 top-4 size-24" />
          <div className="min-h-20 pr-24">
            <p className="text-sm font-semibold">Received</p>
            <p className="text-4xl font-extrabold tracking-tight">{inr(received)}</p>
            <p className="font-semibold">{left == null ? 'No amount agreed yet' : left === 0 ? 'Fully paid' : `${inr(left)} still to come`}</p>
          </div>
          {!!p.budget && <div className="h-2 overflow-hidden rounded-full bg-white/30"><div className="h-2 rounded-full bg-white" style={{ width: `${Math.min(100, Math.round((received / p.budget) * 100))}%` }} /></div>}
        </section>
        {p.description?.trim() && <p className="whitespace-pre-wrap text-content-soft">{p.description.trim()}</p>}

        <section>
          <div className="flex justify-between font-bold text-content-soft"><h2>To do</h2>{todos.length > 0 && <span>{todos.filter(isDone).length} of {todos.length} done</span>}</div>
          {todos.length === 0 && <p className="py-3 text-content-muted">Nothing yet. Press Add to write one.</p>}
          <ul className="divide-y divide-hairline">
            {todos.map((e) => (
              <li key={e.id} className="flex items-center gap-2">
                <label className="flex min-h-14 min-w-0 flex-1 cursor-pointer items-center gap-3 py-2">
                  <input type="checkbox" checked={isDone(e)} onChange={() => tick(e)} className="peer sr-only" />
                  <span className={cn('grid size-6.5 shrink-0 place-items-center rounded-lg border-2 peer-focus-visible:ring-3 peer-focus-visible:ring-[var(--brand-ring)]', isDone(e) ? 'border-[#0b7a43] bg-[#0b7a43] text-white' : 'border-content-muted')}>{isDone(e) && <Check className="size-4" strokeWidth={3} />}</span>
                  <span className={cn('min-w-0 flex-1 break-words font-semibold', isDone(e) && 'text-content-muted line-through')}>{e.title}</span>
                </label>
                {e.link && <a href={e.link} target="_blank" rel="noreferrer" className="text-sm font-bold text-brand-strong hover:underline">Open link</a>}
                {e.due_date && <span className="text-sm text-content-muted">{shortDay(e.due_date)}</span>}
                {remove(e, e.title ?? 'to-do')}
              </li>
            ))}
          </ul>
        </section>

        <section>
          <h2 className="font-bold text-content-soft">Payments and notes</h2>
          {log.length === 0 && <p className="py-3 text-content-muted">Nothing yet.</p>}
          <ul className="divide-y divide-hairline">
            {log.map((e) => (
              <li key={e.id} className="flex min-h-14 items-center gap-2 py-2">
                <div className="min-w-0 flex-1">
                  <p className="whitespace-pre-wrap break-words font-semibold">{e.kind === 'payment' ? `${inr(e.amount)} received` : e.body}</p>
                  <p className="text-sm text-content-muted">{(e.kind === 'payment' ? [shortDay(e.happened_on ?? e.created_at), e.method, e.body] : ['Note', shortDay(e.created_at)]).filter(Boolean).join(', ')}</p>
                </div>
                {remove(e, e.kind)}
              </li>
            ))}
          </ul>
        </section>
      </div>

      {open === 'add' && <AddDialog onClose={() => setOpen(null)} onAdd={async (body) => {
        const problem = await send('/entries', 'POST', body);
        if (!problem) { setOpen(null); void load(); }
        return problem;
      }} />}
      {open === 'edit' && <ExternalForm project={p} onClose={() => setOpen(null)} onSave={async (body) => {
        const problem = await send('', 'PATCH', body);
        if (!problem) { setOpen(null); void load(); }
        return problem;
      }} />}
      {open === 'delete' && (
        <Dialog title="Delete this project?" onClose={() => setOpen(null)}>
          <p className="text-content-soft">Its to-dos, payments and notes go too. You cannot undo this.</p>
          <WideButton variant="destructive" onClick={async () => {
            const problem = await send('', 'DELETE');
            if (problem) toast.error(problem);
            else router.push('/dashboard/projects/external');
          }}>Delete</WideButton>
          <WideButton variant="surface" onClick={() => setOpen(null)}>Keep it</WideButton>
        </Dialog>
      )}
      {removing && (
        <Dialog title="Delete this?" onClose={() => setRemoving(null)}>
          <p className="break-words text-content-soft">{removing.kind === 'payment' ? `${inr(removing.amount)} received` : removing.title ?? removing.body}</p>
          <WideButton variant="destructive" onClick={() => { void sendAndLoad(`/entries/${removing.id}`, 'DELETE'); setRemoving(null); }}>Delete</WideButton>
          <WideButton variant="surface" onClick={() => setRemoving(null)}>Keep it</WideButton>
        </Dialog>
      )}
    </div>
  );
}

const KINDS = [['todo', 'To-do'], ['payment', 'Payment'], ['note', 'Note']] as const;
const METHODS = ['UPI', 'Bank transfer', 'Cash', 'Other'].map((m) => [m, m] as const);

function Pick<T extends string>({ name, options, value, onChange }: { name: string; options: readonly (readonly [T, string])[]; value: T; onChange: (v: T) => void }) {
  return (
    <fieldset className="flex flex-wrap gap-2">
      <legend className="sr-only">{name}</legend>
      {options.map(([key, label]) => (
        <label key={key} className="flex min-h-11 cursor-pointer items-center rounded-full bg-surface-subtle px-4 text-base font-bold has-checked:bg-content has-checked:text-white has-focus-visible:ring-3 has-focus-visible:ring-[var(--brand-ring)]">
          <input type="radio" name={name} className="sr-only" checked={value === key} onChange={() => onChange(key)} />{label}
        </label>
      ))}
    </fieldset>
  );
}

function AddDialog({ onAdd, onClose }: { onAdd: (body: Partial<ProjectEntry>) => Promise<string | null>; onClose: () => void }) {
  const [kind, setKind] = useState<(typeof KINDS)[number][0]>('todo');
  const [text, setText] = useState('');
  const [amount, setAmount] = useState('');
  const [due, setDue] = useState('');
  const [method, setMethod] = useState('UPI');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(ev: React.FormEvent) {
    ev.preventDefault();
    const words = text.trim();
    const n = Number(amount.replace(/[₹,\s]/g, ''));
    if (kind === 'payment' ? !(n > 0) : !words) return setError(kind === 'payment' ? 'Enter the amount you received.' : 'Write something first.');
    setBusy(true);
    const problem = await onAdd(kind === 'todo' ? { kind: 'task', title: words, due_date: due || null } : kind === 'payment' ? { kind: 'payment', amount: n, method, body: words || null } : { kind: 'note', body: words });
    setBusy(false);
    setError(problem);
  }

  return (
    <Dialog title="Add" onClose={onClose}>
      <form onSubmit={save} className="flex flex-col gap-4">
        <Pick name="What to add" options={KINDS} value={kind} onChange={(k) => { setKind(k); setError(null); }} />
        {kind === 'payment' && (
          <>
            <FieldLabel label="Amount received (₹)"><Input inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} className="text-base" /></FieldLabel>
            <Pick name="How it was paid" options={METHODS} value={method} onChange={setMethod} />
          </>
        )}
        <FieldLabel label={kind === 'todo' ? 'What do you need to do?' : kind === 'payment' ? 'Note (optional)' : 'Note'}>
          {kind === 'note' ? <Textarea rows={4} maxLength={4000} value={text} onChange={(e) => setText(e.target.value)} className="text-base" /> : <Input maxLength={kind === 'todo' ? 200 : 4000} value={text} onChange={(e) => setText(e.target.value)} className="text-base" />}
        </FieldLabel>
        {kind === 'todo' && <FieldLabel label="By (optional)"><Input type="date" value={due} onChange={(e) => setDue(e.target.value)} className="text-base" /></FieldLabel>}
        {error && <p role="alert" className="text-sm font-semibold text-danger">{error}</p>}
        <WideButton type="submit" variant="brand" busy={busy}>Save</WideButton>
      </form>
    </Dialog>
  );
}
