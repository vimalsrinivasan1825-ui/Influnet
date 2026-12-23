import { NextResponse } from 'next/server';
import { z } from 'zod';
import { withAuth, jsonError } from '@/lib/api';
import { enforceRateLimit } from '@/lib/rate-limit';

/**
 * What happens inside an external project (migration 213): tasks,
 * deliverables, payments received and notes, one table with a `kind`.
 *
 * GET    /api/personal-projects/[id]                 → { project, entries, totals }
 * POST   /api/personal-projects/[id]/entries         → { entry }
 * PATCH  /api/personal-projects/[id]/entries/[entryId] → { entry }
 * DELETE /api/personal-projects/[id]/entries/[entryId] → { ok }
 *
 * The caller's own client does every read and write, so owner-only RLS is the
 * guard (and its insert check requires the parent project to be theirs).
 */

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Dates look like 2026-12-31').nullable().optional();
const opt = (max: number) =>
  z.string().trim().max(max).transform((v) => (v === '' ? null : v)).nullable().optional();

const Entry = z.object({
  kind: z.enum(['task', 'deliverable', 'payment', 'note']),
  title: opt(200),
  body: opt(4000),
  done: z.boolean().optional(),
  status: z.enum(['todo', 'in_progress', 'submitted', 'approved', 'posted']).nullable().optional(),
  due_date: day,
  link: opt(500).refine((v) => !v || /^https?:\/\//i.test(v), 'Links start with http:// or https://'),
  amount: z.number().positive().max(1e10).nullable().optional(),
  happened_on: day,
  method: opt(40),
  sort: z.number().int().min(0).max(1_000_000).optional(),
});

function shapeProblem(e: Partial<z.infer<typeof Entry>>): string | null {
  if ((e.kind === 'task' || e.kind === 'deliverable') && !e.title) return 'Give it a title';
  if (e.kind === 'payment' && !e.amount) return 'Enter the amount received';
  if (e.kind === 'note' && !e.body) return 'Write the note';
  return null;
}

export interface ProjectTotals {
  received: number;
  balance: number | null;
  tasks: number;
  tasksDone: number;
  deliverables: number;
  deliverablesPosted: number;
}

export function totalsOf(budget: number | null, entries: any[]): ProjectTotals {
  const received = entries.filter((e) => e.kind === 'payment').reduce((s, e) => s + Number(e.amount ?? 0), 0);
  const tasks = entries.filter((e) => e.kind === 'task');
  const dels = entries.filter((e) => e.kind === 'deliverable');
  return {
    received,
    balance: budget == null ? null : Math.max(0, Number(budget) - received),
    tasks: tasks.length,
    tasksDone: tasks.filter((t) => t.done).length,
    deliverables: dels.length,
    deliverablesPosted: dels.filter((d) => d.status === 'posted').length,
  };
}

type Ctx = { params: Promise<{ id: string; entryId?: string }> };
const UUID = /^[0-9a-f-]{36}$/i;

export async function getProject(req: Request, ctx: Ctx) {
  try {
    const auth = await withAuth(req);
    if (!auth.ok) return auth.res;
    const { supabase, user } = auth;
    const { id } = await ctx.params;
    if (!UUID.test(id)) return jsonError(404, 'Not found');
    const { data: project, error } = await supabase
      .from('personal_projects').select('*').eq('id', id).eq('owner_user_id', user.id).maybeSingle();
    if (error) return jsonError(500, 'Could not load the project', error);
    if (!project) return jsonError(404, 'Not found');
    const { data: entries, error: e2 } = await supabase
      .from('personal_project_entries').select('*').eq('project_id', id)
      .order('sort', { ascending: true }).order('created_at', { ascending: true }).limit(1000);
    if (e2) return jsonError(500, 'Could not load the project', e2);
    return NextResponse.json({ project, entries: entries ?? [], totals: totalsOf(project.budget, entries ?? []) });
  } catch (error) {
    return jsonError(500, 'Internal server error', error);
  }
}

export async function createEntry(req: Request, ctx: Ctx) {
  try {
    const auth = await withAuth(req);
    if (!auth.ok) return auth.res;
    const { supabase, user } = auth;
    const limited = await enforceRateLimit(req, { bucket: 'personal_project_entries:write', limit: 120, windowMs: 60_000, key: user.id });
    if (limited) return limited;
    const { id } = await ctx.params;
    if (!UUID.test(id)) return jsonError(404, 'Not found');

    const parsed = Entry.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return jsonError(400, parsed.error.issues[0]?.message ?? 'Validation failed');
    const problem = shapeProblem(parsed.data);
    if (problem) return jsonError(400, problem);

    const { data: project } = await supabase
      .from('personal_projects').select('id').eq('id', id).eq('owner_user_id', user.id).maybeSingle();
    if (!project) return jsonError(404, 'Not found');

    const row: Record<string, unknown> = { ...parsed.data, project_id: id, owner_user_id: user.id };
    if (parsed.data.kind === 'deliverable' && !parsed.data.status) row.status = 'todo';
    if (parsed.data.kind === 'payment' && !parsed.data.happened_on) row.happened_on = new Date().toISOString().slice(0, 10);
    const { data, error } = await supabase.from('personal_project_entries').insert(row).select('*').single();
    if (error) return jsonError(500, 'Could not save', error);
    return NextResponse.json({ entry: data }, { status: 201 });
  } catch (error) {
    return jsonError(500, 'Internal server error', error);
  }
}

export async function updateEntry(req: Request, ctx: Ctx) {
  try {
    const auth = await withAuth(req);
    if (!auth.ok) return auth.res;
    const { supabase, user } = auth;
    const { id, entryId } = await ctx.params;
    if (!UUID.test(id) || !entryId || !UUID.test(entryId)) return jsonError(404, 'Not found');
    const parsed = Entry.omit({ kind: true }).partial().safeParse(await req.json().catch(() => null));
    if (!parsed.success) return jsonError(400, parsed.error.issues[0]?.message ?? 'Validation failed');
    if (Object.keys(parsed.data).length === 0) return jsonError(400, 'Nothing to update');
    const { data, error } = await supabase
      .from('personal_project_entries').update(parsed.data)
      .eq('id', entryId).eq('project_id', id).eq('owner_user_id', user.id)
      .select('*').maybeSingle();
    if (error) {
      if ((error as { code?: string }).code === '23514') return jsonError(400, 'That would leave this item empty');
      return jsonError(500, 'Could not update', error);
    }
    if (!data) return jsonError(404, 'Not found');
    return NextResponse.json({ entry: data });
  } catch (error) {
    return jsonError(500, 'Internal server error', error);
  }
}

export async function deleteEntry(req: Request, ctx: Ctx) {
  try {
    const auth = await withAuth(req);
    if (!auth.ok) return auth.res;
    const { supabase, user } = auth;
    const { id, entryId } = await ctx.params;
    if (!UUID.test(id) || !entryId || !UUID.test(entryId)) return jsonError(404, 'Not found');
    const { data, error } = await supabase
      .from('personal_project_entries').delete()
      .eq('id', entryId).eq('project_id', id).eq('owner_user_id', user.id).select('id');
    if (error) return jsonError(500, 'Could not delete', error);
    if (!data?.length) return jsonError(404, 'Not found');
    return NextResponse.json({ ok: true });
  } catch (error) {
    return jsonError(500, 'Internal server error', error);
  }
}
