'use client';

/**
 * One project: the steps, the one thing to do now, the deal, and the road from
 * start to finish. Everything rare is behind the three dots. Whose turn it is
 * and what the button does come from projectMoment() in packages/core.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { ArrowLeft, CalendarDays, ChevronRight, Clapperboard, IndianRupee, Loader2, MessageCircle } from 'lucide-react';
import { afterAct, dueIn, isJudging, liveClaim, projectMoment, projectPartner, projectPath, projectSide, workOnShow, type OutsidePaymentClaim } from '@influnet/core';
import { createClient } from '@/lib/supabase/client';
import { apiFetch } from '@/lib/api-client';
import { useRealtimeRefresh } from '@/hooks/use-realtime-refresh';
import { rupees, shortDay, type ProjectRow } from '@/lib/project-view';
import { Button, ButtonLink } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { EntryContent, NowCard, PathList, StepRail, type ProjectEntry } from '@/components/dashboard/project/project-now';
import { PaymentProof, useProjectJob } from '@/components/dashboard/project/project-job';
import { ProjectMore } from '@/components/dashboard/project/project-more';
import { ChangeDeal } from '@/components/dashboard/project/change-deal';
import { ProjectDocuments } from '@/components/dashboard/project/project-documents';
import { ProjectReviews } from '@/components/dashboard/project/project-reviews';

export default function ProjectPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [me, setMe] = useState<string | null>(null);
  const [project, setProject] = useState<ProjectRow>();
  const [username, setUsername] = useState<string | null>(null);
  const [entries, setEntries] = useState<ProjectEntry[]>([]);
  const [claims, setClaims] = useState<OutsidePaymentClaim[]>([]);
  const [error, setError] = useState<{ text: string; retry: boolean } | null>(null);
  const [deal, setDeal] = useState<'form' | 'list' | null>(null);
  const [opening, setOpening] = useState(false);

  const load = useCallback(async () => {
    const readProject = () => apiFetch<{ project: ProjectRow; other_party?: { username?: string | null } | null }>(`/api/projects/${id}`);
    const [first, feed, money] = await Promise.all([
      readProject(),
      apiFetch<{ entries: ProjectEntry[] }>(`/api/projects/${id}/stage-entries`),
      apiFetch<{ settled?: number; claims?: OutsidePaymentClaim[] }>(`/api/projects/${id}/payments`),
    ]);
    // Reading payments can settle one Razorpay took whose webhook never came,
    // which makes the project read beside it stale.
    const res = (money.data?.settled ?? 0) > 0 ? await readProject() : first;
    if (res.ok && res.data) {
      setProject(res.data.project);
      setUsername(res.data.other_party?.username ?? null);
      setError(null);
    } else {
      const shut = res.status === 403 || res.status === 404;
      setError({ text: shut ? 'This project does not exist, or it is not yours.' : res.error || 'Could not load this project.', retry: !shut });
    }
    if (feed.ok && feed.data) setEntries(feed.data.entries ?? []);
    if (money.ok && money.data) setClaims(money.data.claims ?? []);
  }, [id]);

  useEffect(() => {
    void createClient().auth.getUser().then(({ data }) => { setMe(data.user?.id ?? null); void load(); });
  }, [load]);

  const partner = project ? projectPartner(project, me) : null;
  const claim = project ? liveClaim(claims, project.current_stage) : null;
  const job = useProjectJob({
    project, me, claim, partner: partner?.short ?? 'them', onChanged: load,
    onRate: () => document.getElementById('rate')?.scrollIntoView({ behavior: 'smooth' }),
    onDeal: (form) => setDeal(form ? 'form' : 'list'),
  });

  const busy = useRef(false);
  useEffect(() => { busy.current = job.busy !== null; }, [job.busy]);
  useRealtimeRefresh({
    channelName: `project-detail-live-${id}`,
    enabled: !!id,
    watches: [
      { table: 'campaign_projects', filters: [`id=eq.${id}`] },
      { table: 'project_stage_items', filters: [`project_id=eq.${id}`] },
      { table: 'project_stage_entries', filters: [`project_id=eq.${id}`] },
      { table: 'project_change_requests', filters: [`project_id=eq.${id}`] },
      { table: 'project_payment_claims', filters: [`project_id=eq.${id}`] },
    ],
    onChange: () => void load(),
    shouldDefer: () => busy.current,
    // Backstop for a page channel that failed to subscribe.
    notifyTypes: ['project_stage', 'project_cancel'],
  });

  if (!project || !partner || !me) {
    return (
      <div className="mx-auto flex max-w-3xl flex-col gap-5 p-4 sm:p-6">
        {error ? (
          <div className="flex flex-col items-start gap-4 py-10">
            <h1 className="text-2xl font-extrabold">{error.text}</h1>
            <div className="flex gap-2">
              {error.retry && <Button variant="brand" size="xl" onClick={() => void load()}>Try again</Button>}
              <ButtonLink href="/dashboard/projects" variant="surface" size="xl">All projects</ButtonLink>
            </div>
          </div>
        ) : <><Skeleton className="h-12 w-60" /><Skeleton className="h-64 rounded-[30px]" /><Skeleton className="h-24 rounded-3xl" /></>}
      </div>
    );
  }

  const brand = projectSide(project, me) === 'business';
  const moment = projectMoment(project, me, partner.short);
  const path = projectPath(project);
  const finished = project.status === 'completed';
  const label = moment.turn === 'you' ? 'Your turn' : moment.turn === 'them' ? `Waiting for ${partner.short}` : finished ? 'Finished' : 'Closed';
  const judging = isJudging(moment);
  const work = judging ? workOnShow(project, entries) : undefined;
  const asked = moment.primary?.act === 'confirm_payment' ? claim : null;
  const profileHref = username && !partner.deleted ? `/${username}` : undefined;
  const files = entries.filter((e) => e.file_url || e.link_url).reverse();
  // Reminders live in the app only.
  const shown = moment.secondary?.act === 'remind' ? { ...moment, secondary: undefined } : moment;

  const left = project.status === 'active' ? dueIn(project.due_date) : null;
  const facts = [
    project.is_barter ? null : { Icon: IndianRupee, label: brand ? 'You pay' : 'You get', value: project.budget ? rupees(project.budget) : 'Not set', note: project.budget ? 'in total' : null },
    project.due_date ? { Icon: CalendarDays, label: 'Due', value: shortDay(project.due_date.slice(0, 10)), note: left } : null,
    project.deliverables?.trim() ? { Icon: Clapperboard, label: brand ? 'You get' : 'You make', value: project.deliverables.trim(), note: null, wide: true } : null,
  ].filter((f) => f !== null);

  async function message() {
    if (project!.conversation_id) return router.push(`/dashboard/messages?conv=${project!.conversation_id}`);
    setOpening(true);
    const res = await apiFetch<{ conversation: { id: string } }>('/api/conversations', { method: 'POST', body: JSON.stringify({ other_user_id: partner!.id }) });
    setOpening(false);
    if (res.ok && res.data) router.push(`/dashboard/messages?conv=${res.data.conversation.id}`);
    else toast.error(res.error || 'Could not open the chat.');
  }

  return (
    <div className="min-h-full bg-surface-card">
      <div className="mx-auto flex max-w-3xl flex-col gap-6 p-4 pb-16 sm:p-6">
        <header className="flex items-center gap-3">
          <Link href="/dashboard/projects" aria-label="All projects" className="grid size-11 shrink-0 place-items-center rounded-full bg-surface-subtle hover:bg-hairline"><ArrowLeft className="size-5" /></Link>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-xl font-extrabold tracking-tight text-content">{project.title}</h1>
            {profileHref
              ? <Link href={profileHref} className="flex w-fit max-w-full items-center gap-0.5 text-sm font-medium text-content-soft hover:text-content hover:underline"><span className="truncate">with {partner.name}</span><ChevronRight className="size-4 shrink-0" /></Link>
              : <p className="truncate text-sm font-medium text-content-soft">with {partner.name}</p>}
          </div>
          {partner.id && !partner.deleted && (
            <button type="button" onClick={() => void message()} disabled={opening} aria-label={`Message ${partner.name}`} className="flex h-11 shrink-0 items-center gap-2 rounded-full bg-content px-3.5 text-base font-bold! text-white hover:opacity-90 disabled:opacity-60 sm:px-5">
              {opening ? <Loader2 className="size-5 animate-spin" /> : <MessageCircle className="size-5" />}<span className="hidden sm:inline">Message</span>
            </button>
          )}
          <ProjectMore project={project} me={me} partner={partner} profileHref={profileHref} onDeal={() => setDeal('list')} onChanged={() => void load()} />
        </header>

        {path.step >= 0 && project.status !== 'cancelled' && <StepRail path={path} />}

        <NowCard moment={shown} label={label} next={moment.turn === 'you' ? afterAct(project, moment.primary?.act, partner.short) : null} busy={job.busy} error={job.error} onAct={job.act}>
          {asked && <PaymentProof claim={asked} />}
          {work && <EntryContent entry={work} onCard />}
          {judging && !work && moment.primary?.act !== 'approve_final' && <p className="text-sm">Nothing was added here. It may be in your chat with {partner.short}.</p>}
        </NowCard>

        {facts.length > 0 && (
          <dl className="grid grid-cols-2 gap-2.5">
            {facts.map((f) => (
              <div key={f.label + f.value} className={`flex min-w-0 items-center gap-3 rounded-3xl bg-surface-subtle p-3.5 ${'wide' in f || facts.filter((x) => !('wide' in x)).length === 1 ? 'col-span-2' : ''}`}>
                <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-surface-card text-brand"><f.Icon className="size-5" aria-hidden /></span>
                <div className="min-w-0">
                  <dt className="text-sm font-semibold text-content-soft">{f.label}</dt>
                  <dd className="line-clamp-3 break-words text-base font-extrabold text-content">{f.value}</dd>
                  {f.note && <dd className="text-sm text-content-soft">{f.note}</dd>}
                </div>
              </div>
            ))}
          </dl>
        )}
        {project.description?.trim() && <p className="whitespace-pre-wrap text-base text-content-soft">{project.description.trim()}</p>}

        {finished && <ProjectReviews projectId={id} me={me} partner={partner.short} />}

        <section>
          <h2 className="pb-2 text-lg font-extrabold text-content">From start to finish</h2>
          <PathList path={path} renderStep={(stages) => {
            const sent = entries.filter((e) => stages.includes(e.stage_key));
            return sent.length === 0 ? <p className="text-content-muted">Nothing was sent in this step.</p> : sent.map((e) => <Entry key={e.id} entry={e} me={me} />);
          }} />
        </section>

        <section className="flex flex-col gap-4">
          <h2 className="text-lg font-extrabold text-content">Files and receipts</h2>
          {files.map((e) => <Entry key={e.id} entry={e} me={me} />)}
          <ProjectDocuments projectId={id} />
        </section>
      </div>

      {job.dialogs}
      {deal && <ChangeDeal project={project} me={me} partner={partner} startOnForm={deal === 'form'} onClose={() => setDeal(null)} onChanged={() => void load()} />}
    </div>
  );
}

function Entry({ entry, me }: { entry: ProjectEntry; me: string }) {
  return (
    <article className="flex min-w-0 flex-col gap-1.5">
      <p className="text-sm text-content-muted">{entry.author?.id === me ? 'You' : entry.author?.name || 'Deleted account'}, {shortDay(entry.created_at)}</p>
      <EntryContent entry={entry} />
    </article>
  );
}
