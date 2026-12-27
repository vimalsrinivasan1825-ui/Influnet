'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { apiFetch } from '@/lib/api-client';
import type { ProjectRow } from '@/lib/project-view';
import { ProjectBoard } from '@/components/dashboard/project/project-board';

export default function PlanningBoardPage() {
  const { id } = useParams<{ id: string }>();
  const [project, setProject] = useState<ProjectRow | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void apiFetch<{ project: ProjectRow }>(`/api/projects/${id}`).then((r) => {
      if (r.ok && r.data) setProject(r.data.project);
      else setError(r.error || 'Could not load this project.');
    });
  }, [id]);
  return (
    <div className="flex h-[calc(100vh-4rem)] flex-col bg-surface-card">
      <header className="flex items-center gap-3 px-4 py-3">
        <Link href={`/dashboard/projects/${id}`} aria-label="Back to the project" className="grid size-11 shrink-0 place-items-center rounded-full bg-surface-subtle hover:bg-hairline"><ArrowLeft className="size-5" /></Link>
        <div className="min-w-0"><h1 className="text-lg font-extrabold">Planning board</h1><p className="truncate text-sm text-content-muted">{project?.title}</p></div>
      </header>
      {error ? <p role="alert" className="p-6 text-danger">{error}</p> : project && <ProjectBoard project={project} />}
    </div>
  );
}
