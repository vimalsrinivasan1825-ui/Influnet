'use client';

/** Change the deal: one side asks, the other says yes or no. */
import { useCallback, useEffect, useState } from 'react';
import { DEAL_ENDED, DEAL_LABELS, dealChanges, dealFormOf, flowOf, type DealChangeRequest, type DealForm, type ProjectPartner } from '@influnet/core';
import { apiFetch } from '@/lib/api-client';
import { rupees, shortDay, type ProjectRow } from '@/lib/project-view';
import { Input, Textarea } from '@/components/ui/input';
import { Dialog } from './dialog';
import { FieldLabel, WideButton } from './project-job';

function show(key: string, val: unknown): string {
  if (val == null || val === '') return 'Not set';
  if (key === 'budget' || key === 'advance_amount') return rupees(Number(val));
  if (key === 'due_date') return shortDay(String(val).slice(0, 10));
  return String(val);
}

export function ChangeDeal({ project, me, partner, startOnForm, onClose, onChanged }: {
  project: ProjectRow;
  me: string | null;
  partner: ProjectPartner;
  startOnForm: boolean;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [all, setAll] = useState<DealChangeRequest[] | null>(null);
  const [form, setForm] = useState<DealForm | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const hasAdvance = flowOf(project).stages.includes('advance_payment');
  const canAsk = project.status === 'active' && !partner.deleted;
  const url = `/api/projects/${project.id}/change-requests`;

  const load = useCallback(async () => {
    const res = await apiFetch<{ change_requests: DealChangeRequest[] }>(url);
    if (!res.ok || !res.data) { setProblem(res.error || 'Could not load the deal.'); return []; }
    setAll(res.data.change_requests);
    return res.data.change_requests;
  }, [url]);
  useEffect(() => {
    void load().then((list) => { if (startOnForm && canAsk && !list.some((c) => c.status === 'pending')) setForm(dealFormOf(project)); });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when it opens
  }, []);

  async function save(tag: string, method: 'POST' | 'PATCH', body: unknown) {
    setBusy(tag);
    setProblem(null);
    const res = await apiFetch(url, { method, body: JSON.stringify(body) });
    setBusy(null);
    onChanged();
    if (!res.ok) { setProblem(res.error || 'Could not save this.'); return; }
    setForm(null);
    void load();
  }

  function send() {
    const result = dealChanges(form!, project, hasAdvance);
    if ('problem' in result) return setProblem(result.problem);
    void save('send', 'POST', { changes: result.changes });
  }

  const set = (key: keyof DealForm) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => { setForm((f) => f && { ...f, [key]: e.target.value }); setProblem(null); };
  const error = problem && <p role="alert" className="text-sm font-semibold text-danger">{problem}</p>;

  if (form) {
    return (
      <Dialog title="Change the deal" onClose={onClose}>
        <p className="text-content-soft">Edit what should change. {partner.short} has to agree.</p>
        {!project.is_barter && (
          <div className="flex gap-3">
            <FieldLabel label="Total (₹)"><Input inputMode="numeric" value={form.budget} onChange={set('budget')} className="text-base" /></FieldLabel>
            {hasAdvance && <FieldLabel label="Paid first (₹)"><Input inputMode="numeric" value={form.advance_amount} onChange={set('advance_amount')} className="text-base" /></FieldLabel>}
          </div>
        )}
        <FieldLabel label="Due"><Input type="date" value={form.due_date} onChange={set('due_date')} className="text-base" /></FieldLabel>
        <FieldLabel label="What gets made"><Textarea rows={3} maxLength={4000} value={form.deliverables} onChange={set('deliverables')} className="text-base" /></FieldLabel>
        <FieldLabel label="Project name"><Input maxLength={200} value={form.title} onChange={set('title')} className="text-base" /></FieldLabel>
        <FieldLabel label="About it"><Textarea rows={3} maxLength={4000} value={form.description} onChange={set('description')} className="text-base" /></FieldLabel>
        {error}
        <WideButton variant="brand" busy={busy === 'send'} onClick={send}>Send to {partner.short}</WideButton>
      </Dialog>
    );
  }

  const waiting = (all ?? []).filter((c) => c.status === 'pending');
  const past = (all ?? []).filter((c) => c.status !== 'pending');
  return (
    <Dialog title="The deal" onClose={onClose}>
      {!all && !problem && <p className="text-content-muted">Loading…</p>}
      {all?.length === 0 && <p className="text-content-soft">{canAsk ? `Nothing has changed. Ask for a new price, date or anything else. ${partner.short} has to agree.` : 'No one asked for a change.'}</p>}
      {waiting.map((c) => {
        const mine = c.proposed_by === me;
        return (
          <section key={c.id} className="flex flex-col gap-3 rounded-3xl bg-surface-subtle p-5">
            <h3 className="text-lg font-extrabold">{mine ? `Waiting for ${partner.short}` : `${partner.short} wants to change the deal`}</h3>
            <dl className="flex flex-col gap-2.5">
              {Object.entries(c.changes).map(([key, val]) => (
                <div key={key}>
                  <dt className="text-sm text-content-soft">{DEAL_LABELS[key] ?? key}</dt>
                  <dd className="whitespace-pre-wrap break-words text-base font-bold">{show(key, val)}</dd>
                  {c.before && key in c.before && c.before[key] !== val && <dd className="text-sm text-content-soft">Now: {show(key, c.before[key])}</dd>}
                </div>
              ))}
            </dl>
            {mine
              ? <WideButton variant="surface" busy={busy === 'withdraw'} disabled={!!busy} onClick={() => save('withdraw', 'PATCH', { request_id: c.id, action: 'withdraw' })}>Take it back</WideButton>
              : <>
                  <WideButton variant="brand" busy={busy === 'accept'} disabled={!!busy} onClick={() => save('accept', 'PATCH', { request_id: c.id, action: 'accept' })}>Agree</WideButton>
                  <WideButton variant="surface" busy={busy === 'reject'} disabled={!!busy} onClick={() => save('reject', 'PATCH', { request_id: c.id, action: 'reject' })}>Keep the deal as it is</WideButton>
                </>}
          </section>
        );
      })}
      {error}
      {all && canAsk && <WideButton variant={waiting.length ? 'surface' : 'brand'} onClick={() => setForm(dealFormOf(project))}>Ask for a change</WideButton>}
      {past.length > 0 && (
        <section>
          <h3 className="pb-1 font-bold text-content-soft">Earlier</h3>
          <ul className="divide-y divide-hairline">
            {past.map((c) => (
              <li key={c.id} className="flex flex-col gap-0.5 py-3">
                {Object.entries(c.changes).map(([k, v]) => <span key={k} className="break-words font-semibold">{DEAL_LABELS[k] ?? k}: {show(k, v)}</span>)}
                <span className="text-sm text-content-muted">{DEAL_ENDED[c.status]}, asked by {c.proposed_by === me ? 'you' : partner.short} on {shortDay(c.created_at)}</span>
                {c.review_note && <span className="text-sm text-content-soft">{c.review_note}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </Dialog>
  );
}
