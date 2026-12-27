'use client';

/** External projects (migration 213): a creator's notebook for customers who are not on Influnet. */
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Plus } from 'lucide-react';
import { apiFetch } from '@/lib/api-client';
import { STATUS_LABEL, fmtDay, inr, type ExternalProject } from '@/lib/external-projects';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { ProjectIcon } from '@/components/dashboard/project-icon';
import { ExternalForm } from '@/components/dashboard/project/external-form';
import { MomentArtImage } from '@/components/dashboard/project/project-now';
import { WideButton } from '@/components/dashboard/project/project-job';
import { ProjectsHeader } from '@/components/dashboard/project/projects-header';

export default function ExternalProjectsPage() {
  const router = useRouter();
  const [projects, setProjects] = useState<ExternalProject[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  const load = useCallback(async () => {
    const res = await apiFetch<{ projects: ExternalProject[] }>('/api/personal-projects');
    if (res.ok && res.data) { setProjects(res.data.projects); setError(null); }
    else setError(res.error || 'Could not load your projects.');
  }, []);
   
  useEffect(() => { void load(); }, [load]);

  const closed = (p: ExternalProject) => p.status === 'completed' || p.status === 'cancelled';
  const live = (projects ?? []).filter((p) => !closed(p));
  const done = (projects ?? []).filter(closed);

  return (
    <div className="min-h-full bg-surface-card">
      <div className="mx-auto flex max-w-3xl flex-col gap-5 p-4 pb-16 sm:p-6">
        <ProjectsHeader tab="external" />
        {error && !projects ? (
          <div role="alert" className="flex flex-col items-start gap-3 py-8"><p className="text-lg font-bold">{error}</p><Button variant="surface" size="xl" onClick={() => void load()}>Try again</Button></div>
        ) : !projects ? <Skeleton className="h-28 rounded-3xl" /> : (
          <>
            {projects.length === 0 && (
              <div className="flex flex-col items-center gap-3 rounded-[30px] bg-surface-subtle px-6 py-12 text-center">
                <MomentArtImage art="camera" className="size-28" />
                <h2 className="text-2xl font-extrabold">Your own notebook</h2>
                <p className="max-w-sm text-content-soft">Money, to-dos and notes for customers who are not on Influnet. Only you see it.</p>
              </div>
            )}
            {live.map((p) => <Row key={p.id} project={p} />)}
            <WideButton variant="surface" onClick={() => setAdding(true)}><Plus /> Add a project</WideButton>
            {projects.length > 0 && <p className="text-center text-sm text-content-muted">Work for customers who are not on Influnet. Only you see it.</p>}
            {done.length > 0 && <h2 className="font-bold text-content-soft">Finished</h2>}
            {done.map((p) => <Row key={p.id} project={p} />)}
          </>
        )}
      </div>
      {adding && (
        <ExternalForm onClose={() => setAdding(false)} onSave={async (body) => {
          const res = await apiFetch<{ project: ExternalProject }>('/api/personal-projects', { method: 'POST', body: JSON.stringify(body) });
          if (!res.ok || !res.data) return res.error || 'Could not add it.';
          router.push(`/dashboard/projects/external/${res.data.project.id}`);
          return null;
        }} />
      )}
    </div>
  );
}

function Row({ project: p }: { project: ExternalProject }) {
  const status = p.status !== 'active' ? STATUS_LABEL[p.status] : p.due_date ? `Due ${fmtDay(p.due_date)}` : 'Going on';
  return (
    <Link href={`/dashboard/projects/external/${p.id}`} className="flex items-center gap-4 rounded-[26px] border border-hairline p-3.5 transition-colors hover:border-hairline-strong hover:bg-surface-muted">
      <ProjectIcon title={p.title} seed={p.id} size={64} />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="line-clamp-2 text-lg font-extrabold leading-snug">{p.title}</span>
        <span className="truncate text-sm text-content-muted">{[p.customer_name, p.budget != null ? inr(p.budget) : null].filter(Boolean).join(' · ') || 'No customer named'}</span>
        <span className="text-sm font-bold text-content-soft">{status}</span>
      </span>
    </Link>
  );
}
