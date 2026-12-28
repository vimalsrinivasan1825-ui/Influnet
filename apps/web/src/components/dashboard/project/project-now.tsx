'use client';

/**
 * The pieces both project pages are drawn from: the job card, the step rail and
 * the line from start to finish. The words and buttons come from projectMoment()
 * and projectPath() in packages/core, the same as in the app
 * (apps/mobile/components/project-now.tsx).
 */
import type { ReactNode } from 'react';
import { ArrowRight, Check, ChevronDown, ExternalLink, FileText, Loader2, Undo2 } from 'lucide-react';
import type { ProjectAct, ProjectMoment, ProjectPath } from '@influnet/core';
import { cn } from '@/lib/utils';

export function MomentArtImage({ art, className }: { art: ProjectMoment['art']; className?: string }) {
  // eslint-disable-next-line @next/next/no-img-element -- a fixed 20 KB picture
  return <img src={`/projects/${art}.webp`} alt="" className={cn('object-contain', className)} />;
}

export const isLoud = (m: Pick<ProjectMoment, 'turn' | 'art'>) => m.turn === 'you' || (m.turn === 'none' && m.art === 'trophy');

export function NowCard<A extends string = ProjectAct>({ moment, label, title, line, next, busy, error, onAct, action, children }: {
  moment: ProjectMoment<A>;
  label: string;
  title?: string;
  line?: string;
  /** What follows the button, from afterAct(). */
  next?: string | null;
  busy?: A | null;
  error?: string | null;
  onAct?: (act: A) => void;
  /** The list's own button, in place of the job's. */
  action?: ReactNode;
  children?: ReactNode;
}) {
  const loud = isLoud(moment);
  const button = (b: { label: string; act: A }, second: boolean) => (
    <button
      key={b.act}
      type="button"
      disabled={!!busy}
      onClick={() => onAct?.(b.act)}
      className={cn(
        'inline-flex min-h-12 flex-auto items-center justify-center gap-2 rounded-full px-5 text-base font-bold! transition-opacity hover:opacity-90 focus-visible:outline-3 focus-visible:outline-offset-2 disabled:opacity-60 sm:flex-none sm:px-6',
        loud ? (second ? 'border-[1.5px] border-white/75 text-white outline-white' : 'bg-white text-content outline-white') : 'bg-surface-card text-content outline-content',
      )}
    >
      {busy === b.act && <Loader2 className="size-4 animate-spin" />} {b.label}
    </button>
  );
  return (
    <section
      aria-label={label}
      className={cn('relative flex flex-col gap-4 overflow-hidden rounded-[30px] p-6 sm:p-8', loud ? 'text-white shadow-[var(--shadow-raised)]' : 'bg-surface-subtle text-content')}
      style={loud ? { backgroundImage: 'linear-gradient(120deg, #d90b7c, #ec0b85)' } : undefined}
    >
      <MomentArtImage art={moment.art} className="absolute right-4 top-4 size-24 sm:right-7 sm:top-6 sm:size-36 drop-shadow-[0_10px_12px_rgba(0,0,0,0.3)]" />
      <div className="flex min-h-20 flex-col gap-1.5 pr-24 sm:min-h-28 sm:pr-44">
        <p className={cn('text-sm font-semibold', loud ? 'text-white' : 'text-content-soft')}>{label}</p>
        <h2 className="text-balance text-[1.7rem] font-extrabold leading-[1.12] tracking-[-0.025em] sm:text-4xl">{title ?? moment.title}</h2>
        <p className={cn('text-base font-medium', loud ? 'text-white' : 'text-content-soft')}>{line ?? moment.line}</p>
      </div>
      {moment.note && !title && (
        <blockquote className={cn('rounded-2xl p-4', loud ? 'bg-black/15' : 'bg-surface-card')}>
          <p className="text-sm font-bold">{moment.note.by}</p>
          <p className="whitespace-pre-wrap text-base">{moment.note.body}</p>
        </blockquote>
      )}
      {children}
      {error && <p role="alert" className={cn('rounded-2xl p-3 text-sm font-semibold', loud ? 'bg-black/30' : 'bg-danger-soft text-danger')}>{error}</p>}
      {action ?? ((moment.primary || moment.secondary) && onAct && (
        <div className="flex flex-wrap gap-2">
          {moment.primary && button(moment.primary, false)}
          {moment.secondary && button(moment.secondary, true)}
        </div>
      ))}
      {next && <p className="flex items-center gap-2 text-sm"><ArrowRight className="size-4 shrink-0" /><span><b className="font-bold">Next:</b> {next}</span></p>}
      {moment.undo && onAct && (
        <button type="button" disabled={!!busy} onClick={() => onAct(moment.undo!.act)} className="flex min-h-11 w-fit items-center gap-2 text-left text-base font-semibold underline underline-offset-4 hover:opacity-85 focus-visible:outline-3 focus-visible:outline-current disabled:opacity-60">
          <Undo2 className="size-4 shrink-0" /> {moment.undo.label}
        </button>
      )}
    </section>
  );
}

/** Agree, Create, Review, Pay. */
export function StepRail({ path }: { path: ProjectPath }) {
  return (
    <ol className="flex gap-2" aria-label="Steps">
      {path.steps.map((s, i) => (
        <li key={s} aria-current={i === path.step ? 'step' : undefined} className="flex flex-1 flex-col gap-1.5">
          <span className={cn('h-[7px] rounded-full', i < path.step ? 'bg-content' : i === path.step ? 'bg-brand' : 'bg-hairline-strong')} />
          <span className={cn('text-sm font-bold', i < path.step ? 'text-content' : i === path.step ? 'text-brand-strong' : 'text-content-muted')}>{s}</span>
        </li>
      ))}
    </ol>
  );
}

/** The six small bars under a project in the list. */
export function StepBars({ path }: { path: ProjectPath }) {
  return (
    <div className="flex gap-1" aria-hidden>
      {path.steps.map((s, i) => (
        <span key={s} className={cn('h-1.5 flex-1 overflow-hidden rounded-full', i < path.step ? 'bg-content' : 'bg-surface-subtle')}>
          {i === path.step && <span className="block h-full w-1/2 rounded-full bg-brand" />}
        </span>
      ))}
    </div>
  );
}

/** From start to finish. A step that has begun opens to show what was sent in it. */
export function PathList({ path, renderStep }: { path: ProjectPath; renderStep: (stages: string[], now: boolean) => ReactNode }) {
  return (
    <ol>
      {path.lines.map((l, i) => {
        const done = l.state === 'done' || l.state === 'skipped';
        const now = l.state === 'now';
        const when = now ? 'Now' : l.state === 'skipped' ? 'Skipped' : l.at ? new Date(l.at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '';
        const row = (
          <>
            <span className={cn('z-10 grid size-7 shrink-0 place-items-center rounded-full border-2', done ? 'border-content bg-content text-white' : now ? 'border-brand bg-brand' : 'border-hairline-strong bg-surface-card')}>
              {done && <Check className="size-4" strokeWidth={3} />}
              {now && <span className="size-2.5 rounded-full bg-surface-card" />}
            </span>
            <span className={cn('min-w-0 flex-1 text-base', now ? 'font-extrabold' : 'font-semibold', done || now ? 'text-content' : 'text-content-muted')}>{l.label}</span>
            <span className="text-sm text-content-muted">{when}</span>
          </>
        );
        return (
          <li key={l.label} className="relative">
            {i < path.lines.length - 1 && <span aria-hidden className="absolute bottom-[-10px] left-[13px] top-9 w-0.5 bg-hairline-strong" />}
            {done || now ? (
              <details className="group">
                <summary className="flex min-h-12 cursor-pointer list-none items-center gap-3 rounded-xl focus-visible:outline-2 focus-visible:outline-brand [&::-webkit-details-marker]:hidden">
                  {row}<ChevronDown className="size-4 text-content-muted transition-transform group-open:rotate-180" />
                </summary>
                <div className="flex flex-col gap-4 pb-5 pl-10 pt-1">{renderStep(l.stages, now)}</div>
              </details>
            ) : <div className="flex min-h-12 items-center gap-3 pr-7">{row}</div>}
          </li>
        );
      })}
    </ol>
  );
}

export interface ProjectEntry {
  id: string;
  stage_key: string;
  author: { id: string; name: string | null } | null;
  body: string | null;
  link_url: string | null;
  file_name: string | null;
  file_url: string | null;
  kind?: 'update' | 'submission' | 'change';
  created_at: string;
}

const isImage = (url: string) => /\.(jpe?g|png|webp|gif|heic)(\?|$)/i.test(url);

/** A plan, a draft or an update: the words, the picture, the file or link. */
export function EntryContent({ entry, onCard }: { entry: ProjectEntry; onCard?: boolean }) {
  const links = [
    entry.file_url && !isImage(entry.file_url) ? { url: entry.file_url, label: entry.file_name || 'Open the file', Icon: FileText } : null,
    entry.link_url ? { url: entry.link_url, label: entry.link_url.replace(/^https?:\/\/(www\.)?/, ''), Icon: ExternalLink } : null,
  ].filter((x) => x !== null);
  return (
    <div className="flex min-w-0 flex-col gap-2.5">
      {entry.file_url && isImage(entry.file_url) && (
        <a href={entry.file_url} target="_blank" rel="noreferrer" className="w-fit max-w-full">
          {/* eslint-disable-next-line @next/next/no-img-element -- sent by the other side */}
          <img src={entry.file_url} alt="Open the picture" className="max-h-72 max-w-full rounded-2xl object-contain" />
        </a>
      )}
      {entry.body && <p className={cn('whitespace-pre-wrap break-words text-base', onCard && 'rounded-2xl bg-black/15 p-4')}>{entry.body}</p>}
      {links.map(({ url, label, Icon }) => (
        <a key={url} href={url} target="_blank" rel="noreferrer" className={cn('flex min-h-12 min-w-0 items-center gap-2.5 rounded-2xl px-4 text-base font-bold hover:opacity-85', onCard ? 'bg-white/20' : 'bg-surface-subtle text-content')}>
          <Icon className="size-4.5 shrink-0" /> <span className="truncate">{label}</span>
        </a>
      ))}
    </div>
  );
}
