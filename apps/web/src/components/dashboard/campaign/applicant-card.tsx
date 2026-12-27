'use client';

/** One creator who applied: who they are, what they ask for, and your answer. */
import Link from 'next/link';
import { ChevronRight, Clock, Loader2, Star } from 'lucide-react';
import { levelByNumber, replyBand, type PublicLevelUp } from '@influnet/core';
import type { ApplicantCard as Applicant } from '@/lib/campaign-applicants';
import { rupees } from '@/lib/project-view';
import { cn } from '@/lib/utils';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';

export interface Application {
  id: string;
  pitch: string;
  proposed_rate: number | null;
  status: string;
  creator?: { id: string; name: string | null } | null;
  level_up?: PublicLevelUp | null;
  applicant?: Applicant;
}
export type ApplicantAct = 'accept' | 'shortlist' | 'decline' | 'message';

const TAG: Record<string, string> = { shortlisted: 'On your shortlist', accepted: 'You said yes', declined: 'You said no', withdrawn: 'They took it back' };

export function ApplicantCard({ app, open, busy, onAct }: {
  app: Application;
  /** False once the campaign is closed: the server takes no new yes then. */
  open: boolean;
  busy: ApplicantAct | null;
  onAct: (act: ApplicantAct) => void;
}) {
  const name = app.creator?.name || 'Creator';
  const short = name.split(' ')[0];
  const page = app.applicant?.username;
  const asked = app.applicant?.requestStatus;
  const undecided = app.status === 'applied' || app.status === 'shortlisted';
  const good = app.status === 'shortlisted' || app.status === 'accepted';
  const level = app.level_up ? levelByNumber(app.level_up.level) : null;
  const reply = replyBand(app.level_up?.reply_minutes);
  const button = (label: string, act: ApplicantAct, variant: 'brand' | 'surface') => (
    <Button variant={variant} size="xl" disabled={!!busy} onClick={() => onAct(act)} className="min-h-12 flex-auto rounded-full px-5 text-base font-bold! sm:flex-none">
      {busy === act && <Loader2 className="animate-spin" />} {label}
    </Button>
  );
  const who = (
    <>
      <Avatar src={app.applicant?.avatarUrl ?? undefined} name={name} size="xl" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-lg font-extrabold text-content">{name}</span>
        {(app.applicant?.niche || app.applicant?.city) && <span className="block truncate text-sm text-content-muted">{[app.applicant.niche, app.applicant.city].filter(Boolean).join(' · ')}</span>}
        {page && <span className="text-sm font-bold text-brand-strong">See profile</span>}
      </span>
      {page && <ChevronRight className="size-5 shrink-0 text-content-muted" />}
    </>
  );

  return (
    <article className="flex flex-col gap-4 rounded-[28px] border border-hairline p-5">
      {page ? <Link href={`/${page}`} className="flex items-center gap-4 rounded-2xl hover:opacity-80">{who}</Link> : <div className="flex items-center gap-4">{who}</div>}
      {(TAG[app.status] || app.proposed_rate) && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          {app.proposed_rate ? <p className="text-2xl font-extrabold tabular-nums text-content">{rupees(app.proposed_rate)}</p> : <span />}
          {TAG[app.status] && <span className={cn('rounded-full px-3 py-1 text-sm font-bold', good ? 'bg-brand-soft text-brand-strong' : 'bg-surface-subtle text-content-soft')}>{TAG[app.status]}</span>}
        </div>
      )}
      <p className="whitespace-pre-wrap break-words text-base text-content-soft">{app.pitch}</p>
      {(level || reply || app.level_up?.rating != null) && (
        <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm font-semibold text-content">
          {level && <li>{level.name}, level {level.level}</li>}
          {app.level_up?.rating != null && <li className="flex items-center gap-1.5"><Star className="size-4 fill-current" />{app.level_up.rating} of 5 from {app.level_up.rating_count} {app.level_up.rating_count === 1 ? 'review' : 'reviews'}</li>}
          {reply && <li className="flex items-center gap-1.5"><Clock className="size-4" />Usually replies {reply.charAt(0).toLowerCase() + reply.slice(1)}</li>}
        </ul>
      )}
      {app.status === 'accepted' && app.creator?.id && <div className="flex">{button(`Message ${short}`, 'message', 'brand')}</div>}
      {undecided && (
        <div className="flex flex-wrap items-center gap-2">
          {open && button('Say yes and open a chat', 'accept', 'brand')}
          {app.status === 'applied' && button('Shortlist', 'shortlist', 'surface')}
          {button('No thanks', 'decline', 'surface')}
          {!app.creator?.id ? null : asked === 'accepted' ? (
            <button type="button" disabled={!!busy} onClick={() => onAct('message')} className="min-h-11 w-full text-center text-base font-bold! text-brand-strong hover:underline sm:w-auto sm:px-3">Message {short}</button>
          ) : asked === 'pending' || asked === 'on_hold' ? (
            <p className="w-full text-sm text-content-muted">You sent {short} a request. Waiting for an answer.</p>
          ) : (
            <Link href={`/dashboard/requests/new?to=${app.creator.id}`} className="flex min-h-11 w-full items-center justify-center text-base font-bold text-brand-strong hover:underline sm:w-auto sm:px-3">Send {short} a request instead</Link>
          )}
        </div>
      )}
      {app.status === 'declined' && <div className="flex">{button('Put on the shortlist', 'shortlist', 'surface')}</div>}
    </article>
  );
}
