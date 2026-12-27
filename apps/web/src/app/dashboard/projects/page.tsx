'use client';

/**
 * Projects. The top card is always the next thing to do; below it, the rest in
 * the order they need you. The same screen as the app's Projects tab.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import { ChevronRight, Loader2, RotateCcw } from 'lucide-react';
import { projectMoment, projectPartner, projectPath, sortByTurn, type ProjectMoment } from '@influnet/core';
import { createClient } from '@/lib/supabase/client';
import { apiFetch } from '@/lib/api-client';
import { useRealtimeRefresh } from '@/hooks/use-realtime-refresh';
import { projectMeta, rupees, type ProjectRow } from '@/lib/project-view';
import { cn } from '@/lib/utils';
import { Button, ButtonLink } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { PlanNudge } from '@/components/dashboard/plan-nudge';
import { MomentArtImage, NowCard, StepBars } from '@/components/dashboard/project/project-now';
import { ProjectsHeader } from '@/components/dashboard/project/projects-header';

const QUIET: ProjectMoment = { turn: 'them', title: 'Nothing right now', line: 'We will tell you when a project needs you.', art: 'coin' };

export default function ProjectsPage() {
  const [me, setMe] = useState<string | null>(null);
  const [projects, setProjects] = useState<ProjectRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showFinished, setShowFinished] = useState(false);

  const load = useCallback(async () => {
    const res = await apiFetch<{ projects: ProjectRow[] }>('/api/projects');
    if (res.ok && res.data) { setProjects(res.data.projects ?? []); setError(null); }
    else setError(res.error || 'Could not load your projects.');
  }, []);
  useEffect(() => {
    void createClient().auth.getUser().then(({ data }) => { setMe(data.user?.id ?? null); void load(); });
  }, [load]);

  // The other side moving a project changes whose turn it is.
  useRealtimeRefresh({
    channelName: 'dashboard-projects-live',
    enabled: !!me,
    watches: me ? [{ table: 'campaign_projects', filters: [`owner_user_id=eq.${me}`, `counterparty_user_id=eq.${me}`] }] : [],
    onChange: () => void load(),
    // Backstop for a page channel that failed to subscribe.
    notifyTypes: ['project_stage', 'project_cancel'],
  });

  const all = projects ?? [];
  const isOpen = (p: ProjectRow) => p.status !== 'completed' && p.status !== 'cancelled';
  const withMoment = (p: ProjectRow) => ({ p, m: projectMoment(p, me, projectPartner(p, me).short) });
  const live = sortByTurn(all.filter(isOpen).map(withMoment));
  const finished = all.filter((p) => !isOpen(p)).map(withMoment);
  const next = live[0]?.m.turn === 'you' ? live[0] : null;
  const rest = next ? live.slice(1) : live;
  const total = live.reduce((n, { p }) => n + (Number(p.budget) || 0), 0);

  return (
    <div className="min-h-full bg-surface-card">
      <div className="mx-auto flex max-w-3xl flex-col gap-6 p-4 pb-16 sm:p-6">
        <ProjectsHeader tab="influnet" />
        <PlanNudge />
        {error && !projects ? (
          <div role="alert" className="flex flex-col items-start gap-3 py-8"><p className="text-lg font-bold">{error}</p><Button variant="surface" size="xl" onClick={() => void load()}>Try again</Button></div>
        ) : !projects || !me ? <><Skeleton className="h-64 rounded-[30px]" /><Skeleton className="h-28 rounded-3xl" /></> : (
          <>
            {next ? (
              <NowCard
                moment={next.m}
                label="Your turn"
                title={next.m.title}
                line={[next.p.title, projectPartner(next.p, me).name].join(', ')}
                action={<Link href={`/dashboard/projects/${next.p.id}`} className="inline-flex min-h-12 w-fit items-center rounded-full bg-white px-8 text-base font-bold text-content hover:opacity-90 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-white">Open</Link>}
              />
            ) : live.length > 0 ? <NowCard moment={QUIET} label="All caught up" /> : (
              <div className="flex flex-col items-center gap-3 rounded-[30px] bg-surface-subtle px-6 py-12 text-center">
                <MomentArtImage art="deal" className="size-28" />
                <h2 className="text-2xl font-extrabold">No projects yet</h2>
                <p className="max-w-sm text-content-soft">Agree a deal in a chat, and the project you make together shows up here.</p>
                <ButtonLink href="/dashboard/messages" variant="surface" size="xl" className="rounded-full">Go to messages</ButtonLink>
              </div>
            )}

            {rest.length > 0 && (
              <section className="flex flex-col gap-3">
                <div className="flex justify-between gap-3 text-base font-bold text-content-soft">
                  <h2>{next ? 'Also going on' : 'Going on'}</h2>
                  {total > 0 && <span>{rupees(total)} in all</span>}
                </div>
                {rest.map(({ p, m }) => <Row key={p.id} project={p} moment={m} me={me} />)}
              </section>
            )}

            <section className="flex flex-col gap-3">
              <button type="button" aria-expanded={showFinished} onClick={() => setShowFinished((s) => !s)} className="flex min-h-14 items-center gap-3 border-t border-hairline pt-3 text-left">
                <span className="flex-1"><span className="block text-base font-bold">Finished</span><span className="text-sm text-content-muted">{finished.length > 0 ? `${finished.length} project${finished.length === 1 ? '' : 's'}` : 'Finished, cancelled and deleted projects'}</span></span>
                <ChevronRight className={cn('size-5 text-content-muted transition-transform', showFinished && 'rotate-90')} />
              </button>
              {showFinished && (
                <>
                  {finished.length === 0 && <p className="text-content-soft">Nothing finished yet.</p>}
                  {finished.map(({ p, m }) => <Row key={p.id} project={p} moment={m} me={me} />)}
                  <Deleted me={me} onRestored={load} />
                </>
              )}
            </section>
          </>
        )}
      </div>
    </div>
  );
}

function Row({ project: p, moment: m, me }: { project: ProjectRow; moment: ProjectMoment; me: string }) {
  return (
    <Link href={`/dashboard/projects/${p.id}`} className="flex items-center gap-4 rounded-[26px] border border-hairline p-3.5 transition-colors hover:border-hairline-strong hover:bg-surface-muted">
      <span className="grid size-[72px] shrink-0 place-items-center rounded-3xl bg-surface-subtle"><MomentArtImage art={m.art} className="size-14" /></span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate text-base font-extrabold text-content">{p.title}</span>
        <span className="truncate text-sm text-content-muted">{projectMeta(p, projectPartner(p, me))}</span>
        <span className={cn('text-sm font-bold', m.turn === 'you' ? 'text-brand-strong' : 'text-content-soft')}>{m.turn === 'you' ? `Your turn: ${m.title}` : m.title}</span>
        {p.status === 'active' && <span className="mt-1.5 block"><StepBars path={projectPath(p)} /></span>}
      </span>
    </Link>
  );
}

function Deleted({ me, onRestored }: { me: string; onRestored: () => void }) {
  const [rows, setRows] = useState<ProjectRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void apiFetch<{ projects: ProjectRow[] }>('/api/projects?deleted=true').then((r) => (r.ok && r.data ? setRows(r.data.projects ?? []) : setError(r.error || 'Could not load deleted projects.')));
  }, []);

  async function restore(id: string) {
    setBusy(id);
    const res = await apiFetch(`/api/projects/${id}`, { method: 'PATCH', body: JSON.stringify({ action: 'restore_project' }) });
    setBusy(null);
    if (!res.ok) return void toast.error(res.error || 'Could not bring it back.');
    setRows((r) => r?.filter((p) => p.id !== id) ?? null);
    onRestored();
  }

  return (
    <div className="flex flex-col gap-2 pt-3">
      <h3 className="font-bold text-content-soft">Deleted</h3>
      {error ? <p role="alert" className="text-danger">{error}</p> : !rows ? <Skeleton className="h-14 rounded-2xl" /> : rows.length === 0 ? <p className="text-sm text-content-muted">Nothing deleted.</p> : rows.map((p) => (
        <div key={p.id} className="flex min-h-14 items-center gap-3">
          <span className="min-w-0 flex-1"><span className="block truncate font-bold">{p.title}</span><span className="block truncate text-sm text-content-muted">{projectMeta(p, projectPartner(p, me))}</span></span>
          <Button variant="surface" size="xl" className="rounded-full" disabled={busy === p.id} onClick={() => void restore(p.id)}>{busy === p.id ? <Loader2 className="animate-spin" /> : <RotateCcw />} Bring back</Button>
        </div>
      ))}
    </div>
  );
}
