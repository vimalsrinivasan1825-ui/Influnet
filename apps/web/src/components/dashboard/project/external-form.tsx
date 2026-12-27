'use client';

/** An external project's details. New asks for a name only; edit has everything. */
import { useState } from 'react';
import { PLATFORMS, STATUS_LABEL, type ExternalProject, type ExternalStatus } from '@/lib/external-projects';
import { Input, Select, Textarea } from '@/components/ui/input';
import { Dialog } from './dialog';
import { FieldLabel, WideButton } from './project-job';

export type ExternalBody = Partial<Omit<ExternalProject, 'id' | 'contact_id' | 'updated_at'>>;

export function ExternalForm({ project, onSave, onClose }: {
  project?: ExternalProject;
  /** Resolves to what went wrong, or null. */
  onSave: (body: ExternalBody) => Promise<string | null>;
  onClose: () => void;
}) {
  const [f, setF] = useState({
    title: project?.title ?? '', customer_name: project?.customer_name ?? '', budget: project?.budget != null ? String(project.budget) : '',
    start_date: project?.start_date ?? '', due_date: project?.due_date ?? '', description: project?.description ?? '',
    platforms: project?.platforms ?? [], status: project?.status ?? ('active' as ExternalStatus),
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (key: 'title' | 'customer_name' | 'budget' | 'start_date' | 'due_date' | 'description') => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF((v) => ({ ...v, [key]: e.target.value }));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!f.title.trim()) return setError('Give it a name.');
    const budget = f.budget.trim() === '' ? null : Number(f.budget.replace(/[₹,\s]/g, ''));
    if (budget !== null && !(budget >= 0)) return setError('The amount should be a number.');
    setBusy(true);
    setError(null);
    const problem = await onSave({ ...f, title: f.title.trim(), budget, start_date: f.start_date || null, due_date: f.due_date || null });
    setBusy(false);
    if (problem) setError(problem);
  }

  return (
    <Dialog title={project ? 'Edit details' : 'Add a project'} onClose={onClose}>
      <form onSubmit={save} className="flex flex-col gap-4">
        <FieldLabel label="Project name"><Input autoFocus maxLength={160} value={f.title} onChange={set('title')} placeholder="Diwali reels" className="text-base" /></FieldLabel>
        <FieldLabel label="Customer (optional)"><Input maxLength={160} value={f.customer_name} onChange={set('customer_name')} className="text-base" /></FieldLabel>
        <FieldLabel label="Amount agreed, ₹ (optional)"><Input inputMode="numeric" value={f.budget} onChange={set('budget')} className="text-base" /></FieldLabel>
        {project && (
          <>
            <div className="flex flex-wrap gap-3">
              <FieldLabel label="Starts"><Input type="date" value={f.start_date} onChange={set('start_date')} className="text-base" /></FieldLabel>
              <FieldLabel label="Due"><Input type="date" value={f.due_date} onChange={set('due_date')} className="text-base" /></FieldLabel>
            </div>
            <FieldLabel label="Where it stands">
              <Select value={f.status} onChange={(e) => setF((v) => ({ ...v, status: e.target.value as ExternalStatus }))} className="text-base">
                {(Object.keys(STATUS_LABEL) as ExternalStatus[]).map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
              </Select>
            </FieldLabel>
            <fieldset className="flex flex-wrap gap-2">
              <legend className="pb-1.5 text-sm font-semibold">Where it is posted</legend>
              {PLATFORMS.map((p) => (
                <label key={p} className="flex min-h-10 cursor-pointer items-center rounded-full bg-surface-subtle px-4 font-bold has-checked:bg-content has-checked:text-white has-focus-visible:ring-3 has-focus-visible:ring-[var(--brand-ring)]">
                  <input type="checkbox" className="sr-only" checked={f.platforms.includes(p)} onChange={(e) => setF((v) => ({ ...v, platforms: e.target.checked ? [...v.platforms, p] : v.platforms.filter((x) => x !== p) }))} />{p}
                </label>
              ))}
            </fieldset>
            <FieldLabel label="About it"><Textarea rows={3} maxLength={4000} value={f.description} onChange={set('description')} className="text-base" /></FieldLabel>
          </>
        )}
        {error && <p role="alert" className="text-sm font-semibold text-danger">{error}</p>}
        <WideButton type="submit" variant="brand" busy={busy}>Save</WideButton>
      </form>
    </Dialog>
  );
}
