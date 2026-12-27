'use client';

/** The three dots on a project: the rare things, and the windows behind them. */
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import {
  CANCELLATION_REASONS, cancellationReasonRequiresText, flowOf, isMutualSignoffStage, isSkippableStage,
  paidSoFar, projectSide, stageSignoffAt, stageSkipProposal, type ProjectPartner,
} from '@influnet/core';
import { apiFetch } from '@/lib/api-client';
import { rupees, type ProjectRow } from '@/lib/project-view';
import { ReportDialog } from '@/components/safety/report-dialog';
import { Textarea } from '@/components/ui/input';
import { Dialog } from './dialog';
import { MenuItem, MoreMenu } from './more-menu';
import { FieldLabel, WideButton } from './project-job';

interface Activity { id: string; summary: string; created_at: string; actor: { id: string; name: string | null } | null; metadata?: { amount_rupees?: number } | null }
type Window = 'cancel' | 'report' | 'activity' | 'delete' | null;

export function ProjectMore({ project, me, partner, profileHref, onDeal, onChanged }: {
  project: ProjectRow;
  me: string | null;
  partner: ProjectPartner;
  profileHref?: string;
  onDeal: () => void;
  onChanged: () => void;
}) {
  const router = useRouter();
  const [win, setWin] = useState<Window>(null);
  const [reason, setReason] = useState<string>(CANCELLATION_REASONS[0].value);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const flow = flowOf(project);
  const stage = project.current_stage;
  const live = project.status === 'active' && !partner.deleted;
  const side = projectSide(project, me);
  const mine = stageSignoffAt(project.stage_progress, stage, side);
  const theirs = stageSignoffAt(project.stage_progress, stage, side === 'business' ? 'creator' : 'business');
  const canUndo = live && isMutualSignoffStage(stage, flow) && !!mine && !theirs;
  const canSkip = live && isSkippableStage(stage, flow) && !stageSkipProposal(project.stage_progress, stage) && !project.cancel_requested_by;
  const needsNote = cancellationReasonRequiresText(reason);
  const paid = paidSoFar(project);

  const patch = (body: Record<string, unknown>) => apiFetch(`/api/projects/${project.id}`, { method: 'PATCH', body: JSON.stringify(body) });
  const show = (w: Window) => { setError(null); setWin(w); };

  async function quick(body: Record<string, unknown>, failed: string) {
    const res = await patch(body);
    if (!res.ok) toast.error(res.error || failed);
    onChanged();
  }

  async function finish(body: Record<string, unknown>, failed: string, then: () => void) {
    setBusy(true);
    setError(null);
    const res = await patch(body);
    setBusy(false);
    if (!res.ok) return setError(res.error || failed);
    then();
  }

  const problem = error && <p role="alert" className="text-sm font-semibold text-danger">{error}</p>;

  return (
    <>
      <MoreMenu>
        {profileHref && <MenuItem href={profileHref}>See {partner.short}&rsquo;s profile</MenuItem>}
        {live && <MenuItem onClick={onDeal} note={`${partner.short} has to agree`}>Change the deal</MenuItem>}
        <MenuItem onClick={() => show('activity')}>Everything that happened</MenuItem>
        <MenuItem href={`/dashboard/projects/${project.id}/board`}>Planning board</MenuItem>
        {canUndo && <MenuItem onClick={() => void quick({ action: 'revoke_signoff' }, 'Could not undo it.')} note={`Until ${partner.short} confirms too`}>Undo my last confirmation</MenuItem>}
        {canSkip && <MenuItem onClick={() => void quick({ action: 'propose_skip' }, 'Could not ask.')} note={`${partner.short} has to agree`}>Ask to skip this step</MenuItem>}
        {live && !project.cancel_requested_by && <MenuItem onClick={() => show('cancel')} note={`${partner.short} has to agree`}>Ask to cancel</MenuItem>}
        {partner.id && !partner.deleted && <MenuItem danger onClick={() => show('report')}>Report or block {partner.short}</MenuItem>}
        <MenuItem danger onClick={() => show('delete')}>Delete this project</MenuItem>
      </MoreMenu>

      {win === 'cancel' && (
        <Dialog title="Ask to cancel" onClose={() => setWin(null)}>
          <p className="text-content-soft">{partner.short} sees your reason and has to agree. Nothing is deleted.</p>
          {paid > 0 && <p className="rounded-2xl bg-surface-subtle p-4 text-sm text-content-soft">{rupees(paid)} is already paid. Cancelling does not send it back, so settle that with {partner.short} first.</p>}
          <fieldset className="flex flex-col gap-1.5">
            <legend className="sr-only">Reason</legend>
            {CANCELLATION_REASONS.map((r) => (
              <label key={r.value} className="flex min-h-12 cursor-pointer items-center justify-between gap-3 rounded-2xl border border-hairline-strong px-4 text-base has-checked:border-brand has-checked:font-bold">
                {r.label}<input type="radio" name="cancel-reason" checked={reason === r.value} onChange={() => { setReason(r.value); setError(null); }} className="size-4 accent-brand" />
              </label>
            ))}
          </fieldset>
          <FieldLabel label={needsNote ? 'What happened?' : 'Anything to add (optional)'}><Textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} className="text-base" /></FieldLabel>
          {problem}
          <WideButton variant="destructive" busy={busy} onClick={() => {
            if (needsNote && !note.trim()) return setError(`Tell ${partner.short} what happened.`);
            void finish({ action: 'request_cancellation', reason_category: reason, note: note.trim() || undefined }, 'Could not send this.', () => { setWin(null); setNote(''); onChanged(); });
          }}>Send to {partner.short}</WideButton>
        </Dialog>
      )}
      {win === 'delete' && (
        <Dialog title="Delete this project?" onClose={() => setWin(null)}>
          <p className="text-content-soft">It moves to Deleted projects for you and {partner.short}. Nothing is lost, and either of you can bring it back.</p>
          {problem}
          <WideButton variant="destructive" busy={busy} onClick={() => finish({ action: 'delete_project' }, 'Could not delete this project.', () => router.push('/dashboard/projects'))}>Delete</WideButton>
          <WideButton variant="surface" disabled={busy} onClick={() => setWin(null)}>Keep it</WideButton>
        </Dialog>
      )}
      {win === 'activity' && <ActivityDialog projectId={project.id} me={me} onClose={() => setWin(null)} />}
      {partner.id && <ReportDialog open={win === 'report'} onClose={() => setWin(null)} reportedId={partner.id} reportedName={partner.name} context={{ kind: 'project', projectId: project.id }} />}
    </>
  );
}

function ActivityDialog({ projectId, me, onClose }: { projectId: string; me: string | null; onClose: () => void }) {
  const [rows, setRows] = useState<Activity[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void apiFetch<{ activity: Activity[] }>(`/api/projects/${projectId}/activity`).then((r) => {
      if (r.ok && r.data) setRows(r.data.activity ?? []);
      else setError(r.error || 'Could not load this.');
    });
  }, [projectId]);
  return (
    <Dialog title="Everything that happened" onClose={onClose}>
      {error ? <p role="alert" className="text-danger">{error}</p> : !rows ? <p className="text-content-muted">Loading…</p> : rows.length === 0 ? <p className="text-content-soft">Nothing yet.</p> : (
        <ol className="divide-y divide-hairline">
          {rows.map((ev) => {
            const who = ev.actor ? (ev.actor.id === me ? 'You' : ev.actor.name || 'Someone') : null;
            return (
              <li key={ev.id} className="py-3">
                <p className="font-semibold">
                  {who ? `${who} ${ev.summary.charAt(0).toLowerCase()}${ev.summary.slice(1)}` : ev.summary}
                  {ev.metadata?.amount_rupees != null && ` (${rupees(ev.metadata.amount_rupees)})`}
                </p>
                <p className="text-sm text-content-muted">{new Date(ev.created_at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</p>
              </li>
            );
          })}
        </ol>
      )}
    </Dialog>
  );
}
