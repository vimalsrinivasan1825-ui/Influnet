'use client';

/**
 * What the buttons on the job card do, and the small windows some of them open.
 * The order of calls behind each button is runProjectAct() in packages/core;
 * the server checks every one again. The app's twin is
 * apps/mobile/components/project-job.tsx.
 */
import { useRef, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { ImagePlus, Loader2, X } from 'lucide-react';
import {
  OUTSIDE_PAYMENT_METHODS, approvalCheck, outsidePaymentWay, postStage, projectSide, runProjectAct,
  type ActItem, type OutsidePaymentClaim, type ProjectAct,
} from '@influnet/core';
import { apiFetch } from '@/lib/api-client';
import { uploadToCloudinary } from '@/lib/storage/upload-client';
import { openProjectCheckout } from '@/lib/payments/checkout-client';
import type { ProjectRow } from '@/lib/project-view';
import { Button } from '@/components/ui/button';
import { Input, Textarea } from '@/components/ui/input';
import { Dialog } from './dialog';

const PROOF_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

interface Compose { title: string; body: string; send: string; placeholder: string; media: boolean; kind: 'submission' | 'change' }

/** The buttons that ask for words or files first. */
const COMPOSE: Partial<Record<ProjectAct, (who: string) => Compose>> = {
  write_plan: (who) => ({ title: 'Your plan', body: `${who} reads this before you shoot.`, send: 'Send the plan', placeholder: 'What you will shoot, and how it opens', media: true, kind: 'submission' }),
  send_draft: (who) => ({ title: 'Your draft', body: `${who} checks it and approves it, or asks for a change.`, send: 'Send the draft', placeholder: 'Anything they should know (optional)', media: true, kind: 'submission' }),
  send_work: (who) => ({ title: 'Your work', body: `${who} checks it and approves it, or asks for a change.`, send: 'Send the work', placeholder: 'Anything they should know (optional)', media: true, kind: 'submission' }),
  ask_change: (who) => ({ title: 'What should change?', body: `${who} gets this and sends a new version.`, send: 'Send', placeholder: 'Be specific, so one round is enough', media: false, kind: 'change' }),
  ask_draft_change: (who) => ({ title: 'What should change?', body: `${who} gets this and sends a new draft.`, send: 'Send', placeholder: 'Be specific, so one round is enough', media: false, kind: 'change' }),
  reopen_work: (who) => ({ title: 'Send the work back?', body: `This takes back your approval. ${who} reads your note and sends a new version. You have not paid for this step yet.`, send: 'Send it back', placeholder: 'What is wrong? For example: this is an old reel, please make a new one', media: false, kind: 'change' }),
};

const HAS_WINDOW: ProjectAct[] = ['paid_other', 'refuse_payment', 'confirm_payment', 'agree_cancel'];

export const WideButton = ({ busy, children, ...props }: React.ComponentProps<typeof Button> & { busy?: boolean }) => (
  <Button {...props} disabled={busy || props.disabled} className="min-h-12 w-full rounded-full px-5 text-base font-bold!">
    {busy && <Loader2 className="animate-spin" />} {children}
  </Button>
);

export const FieldLabel = ({ label, children }: { label: string; children: ReactNode }) => (
  <label className="flex min-w-0 flex-1 flex-col gap-1.5 text-sm font-semibold text-content">{label}{children}</label>
);

export function useProjectJob({ project, me, partner, claim, onChanged, onRate, onDeal }: {
  project: ProjectRow | undefined;
  me: string | null;
  partner: string;
  claim: OutsidePaymentClaim | null;
  onChanged: () => void;
  onRate: () => void;
  /** Open "Change the deal", on its form or on the request waiting there. */
  onDeal: (form: boolean) => void;
}): { act: (a: ProjectAct) => void; busy: ProjectAct | null; error: string | null; dialogs: ReactNode } {
  const router = useRouter();
  const [busy, setBusy] = useState<ProjectAct | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<ProjectAct | null>(null);
  const [text, setText] = useState('');
  const [link, setLink] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [method, setMethod] = useState('upi');
  /** A post that went through while the step after it did not: a second try must not post it twice. */
  const posted = useRef('');

  const id = project?.id ?? '';
  const url = `/api/projects/${id}`;
  const send = async (path: string, methodName: 'POST' | 'PATCH', body: unknown, failed: string) => {
    const res = await apiFetch(`${url}${path}`, { method: methodName, body: JSON.stringify(body) });
    return res.ok ? null : res.error || failed;
  };

  function show(a: ProjectAct | null) {
    setOpen(a);
    setText(''); setLink(''); setFile(null);
    posted.current = '';
  }

  async function run(a: ProjectAct, work: () => Promise<string | null>) {
    if (busy) return;
    setBusy(a);
    setError(null);
    const problem = await work().catch((e: unknown) => (e instanceof Error ? e.message : 'Something went wrong. Please try again.'));
    setBusy(null);
    if (problem) setError(problem);
    else show(null);
    // After a problem too: part of it may have gone through, or the other side moved first.
    onChanged();
  }

  /** Read fresh each time: the first read also creates the checklist. */
  async function move(a: ProjectAct): Promise<string | null> {
    const list = await apiFetch<{ items: ActItem[] }>(`${url}/stage-items`);
    if (!list.ok) return list.error || 'Could not load this step.';
    return runProjectAct({
      act: a,
      stage: project!.current_stage,
      side: projectSide(project!, me),
      items: list.data?.items ?? [],
      tick: (item_id) => apiFetch(`${url}/stage-items`, { method: 'PATCH', body: JSON.stringify({ item_id, done: true }) }),
      patch: (body) => apiFetch(url, { method: 'PATCH', body: JSON.stringify(body) }),
    });
  }

  const answer = async (action: 'confirm' | 'reject' | 'withdraw') =>
    claim ? send('/payments/outside', 'PATCH', { claim_id: claim.id, action, reason: action === 'reject' ? text.trim() || undefined : undefined }, 'Could not save this.') : 'This payment changed. Refresh the page.';

  const pay = async () => openProjectCheckout({
    projectId: id,
    stageKey: project!.current_stage,
    onFailed: setError,
    // The webhook may land a moment later; reading payments settles it too.
    onPaid: () => { onChanged(); setTimeout(onChanged, 2500); },
  });

  function act(a: ProjectAct) {
    if (!project || busy) return;
    setError(null);
    if (COMPOSE[a] || HAS_WINDOW.includes(a) || approvalCheck(project, a, partner)) return show(a);
    switch (a) {
      case 'change_deal': return onDeal(true);
      case 'answer_change': return onDeal(false);
      case 'support': return router.push('/dashboard/support');
      case 'rate': return onRate();
      case 'pay': return void run(a, pay);
      case 'withdraw_payment': return void run(a, () => answer('withdraw'));
      default: return void run(a, () => move(a));
    }
  }

  const compose = open ? COMPOSE[open]?.(partner) : undefined;
  const sure = open && project ? approvalCheck(project, open, partner) : null;

  const sendPost = () => run(open!, async () => {
    const body = text.trim();
    const link_url = link.trim() && !/^https?:\/\//i.test(link.trim()) ? `https://${link.trim()}` : link.trim();
    if (open === 'reopen_work') {
      if (!body) return 'Say what should change.';
      // The note and the move go together, so neither can land without the other.
      return send('', 'PATCH', { action: 'reopen_work', stage_key: project!.current_stage, note: body }, 'Could not send it back.');
    }
    if (!body && !link_url && !file) return compose!.media ? 'Write something, or add a file or a link.' : 'Say what should change.';
    const key = [open, body, link_url, file?.name, file?.size, file?.lastModified].join('\n');
    if (posted.current !== key) {
      const up = file ? await uploadToCloudinary(file, 'stage') : null;
      const problem = await send('/stage-entries', 'POST', {
        stage_key: postStage(open!, project!.current_stage), kind: compose!.kind,
        body: body || undefined, link_url: link_url || undefined,
        file_url: up?.url, file_name: up ? file!.name : undefined,
      }, 'Could not send this.');
      if (problem) return problem;
      posted.current = key;
    }
    return move(open!);
  });

  const sendClaim = () => run('paid_other', async () => {
    let proof_path: string | undefined;
    if (file) {
      const sign = await apiFetch<{ path: string; upload_url: string }>(`${url}/payments/outside/proof`, { method: 'POST', body: JSON.stringify({ content_type: file.type }) });
      if (!sign.ok || !sign.data) return sign.error || 'Could not start the upload.';
      const put = await fetch(sign.data.upload_url, { method: 'PUT', headers: { 'content-type': file.type }, body: file });
      if (!put.ok) return 'The screenshot did not upload. Please try again.';
      proof_path = sign.data.path;
    }
    return send('/payments/outside', 'POST', { stage_key: project!.current_stage, method, reference: text.trim() || undefined, proof_path }, 'Could not send this.');
  });

  function pick(f: File | undefined, proof: boolean) {
    if (!f) return;
    if (proof && !PROOF_TYPES.includes(f.type)) return setError('Choose a JPG, PNG or WebP picture.');
    if (f.size > (proof ? 20 : 100) * 1024 * 1024) return setError(proof ? 'That picture is over 20 MB.' : 'That file is over 100 MB. Put it on Drive and paste the link.');
    setError(null);
    setFile(f);
  }

  const close = () => { show(null); setError(null); };
  const problem = error && <p role="alert" className="text-sm font-semibold text-danger">{error}</p>;
  const money = `₹${(claim?.amount ?? 0).toLocaleString('en-IN')}`;

  const dialogs = !open ? null : compose ? (
    <Dialog key={open} title={compose.title} onClose={close}>
      <p className="text-content-soft">{compose.body}</p>
      <Textarea autoFocus aria-label={compose.title} placeholder={compose.placeholder} value={text} onChange={(e) => setText(e.target.value)} maxLength={open === 'reopen_work' ? 2000 : 4000} rows={5} className="text-base" />
      {compose.media && (
        <>
          <FilePick file={file} label="Add a photo or video" note="Up to 100 MB" accept="image/*,video/*" onPick={(f) => pick(f, false)} onClear={() => setFile(null)} />
          <FieldLabel label="Or a link"><Input type="url" inputMode="url" placeholder="Drive, YouTube or Instagram link" value={link} onChange={(e) => setLink(e.target.value)} className="text-base" /></FieldLabel>
        </>
      )}
      {problem}
      <WideButton variant="brand" busy={busy === open} onClick={sendPost}>{compose.send}</WideButton>
    </Dialog>
  ) : sure ? (
    <Dialog key={open} title={sure.title} onClose={close}>
      <p className="text-content-soft">{sure.body}</p>
      {problem}
      <WideButton variant="brand" busy={busy === open} onClick={() => run(open, () => move(open))}>{sure.yes}</WideButton>
      <WideButton variant="surface" disabled={!!busy} onClick={close}>{sure.no}</WideButton>
    </Dialog>
  ) : open === 'paid_other' ? (
    <Dialog key={open} title="How did you pay?" onClose={close}>
      <p className="text-content-soft">{partner} checks this and confirms it. Then the project moves on.</p>
      <fieldset className="flex flex-wrap gap-2">
        <legend className="sr-only">How did you pay?</legend>
        {OUTSIDE_PAYMENT_METHODS.map((m) => (
          <label key={m.key} className="flex min-h-11 cursor-pointer items-center rounded-full bg-surface-subtle px-4 text-base font-bold has-checked:bg-content has-checked:text-white has-focus-visible:ring-3 has-focus-visible:ring-[var(--brand-ring)]">
            <input type="radio" name="pay-method" checked={method === m.key} onChange={() => setMethod(m.key)} className="sr-only" />{m.label}
          </label>
        ))}
      </fieldset>
      <FilePick file={file} label="Add a payment screenshot" note={`Only you and ${partner} can see it`} accept={PROOF_TYPES.join(',')} onPick={(f) => pick(f, true)} onClear={() => setFile(null)} />
      <FieldLabel label="Payment ID (optional)"><Input placeholder="UPI or bank reference" value={text} onChange={(e) => setText(e.target.value)} maxLength={100} className="text-base" /></FieldLabel>
      {problem}
      <WideButton variant="brand" busy={busy === open} onClick={sendClaim}>Send to {partner}</WideButton>
    </Dialog>
  ) : open === 'refuse_payment' ? (
    <Dialog key={open} title="Not received yet?" onClose={close}>
      <p className="text-content-soft">{partner} is told, and can check it and send it again.</p>
      <FieldLabel label="What is wrong (optional)"><Textarea placeholder="I don't see it in my account yet" value={text} onChange={(e) => setText(e.target.value)} maxLength={300} rows={3} className="text-base" /></FieldLabel>
      {problem}
      <WideButton variant="brand" busy={busy === open} onClick={() => run('refuse_payment', () => answer('reject'))}>Tell {partner}</WideButton>
    </Dialog>
  ) : open === 'confirm_payment' ? (
    <Dialog key={open} title={`Confirm ${money}?`} onClose={close}>
      <p className="text-content-soft">Only confirm if the money is in your account. You cannot undo this.</p>
      {problem}
      {/* The money is confirmed by the first call. If the step after it fails, the card offers it again. */}
      <WideButton variant="brand" busy={busy === open} onClick={() => run('confirm_payment', async () => (await answer('confirm')) ?? (await move('confirm_payment'), null))}>Yes, I got it</WideButton>
      <WideButton variant="surface" disabled={!!busy} onClick={close}>Not yet</WideButton>
    </Dialog>
  ) : (
    <Dialog key={open} title="Cancel this project?" onClose={close}>
      <p className="text-content-soft">It closes for you and {partner}. No money moves back by itself.</p>
      {problem}
      <WideButton variant="destructive" busy={busy === open} onClick={() => run('agree_cancel', () => move('agree_cancel'))}>Cancel project</WideButton>
      <WideButton variant="surface" disabled={!!busy} onClick={close}>Keep it</WideButton>
    </Dialog>
  );

  return { act, busy, error: open ? null : error, dialogs };
}

function FilePick({ file, label, note, accept, onPick, onClear }: { file: File | null; label: string; note: string; accept: string; onPick: (f: File | undefined) => void; onClear: () => void }) {
  if (file) {
    return (
      <div className="flex min-h-14 items-center gap-3 rounded-2xl border-2 border-content px-4">
        <span className="min-w-0 flex-1 truncate text-base font-bold">{file.name}</span>
        <button type="button" onClick={onClear} aria-label="Remove the file" className="grid size-10 place-items-center text-content-muted hover:text-content"><X className="size-5" /></button>
      </div>
    );
  }
  return (
    <label className="flex min-h-[72px] cursor-pointer items-center gap-3 rounded-2xl border-2 border-dashed border-hairline-strong px-4 hover:border-content-muted has-focus-visible:border-brand">
      <ImagePlus className="size-6 text-brand" />
      <span><span className="block text-base font-bold">{label}</span><span className="text-sm text-content-muted">{note}</span></span>
      <input type="file" accept={accept} className="sr-only" onChange={(e) => { onPick(e.target.files?.[0]); e.target.value = ''; }} />
    </label>
  );
}

/** What the brand sent as proof, on the creator's job card. */
export function PaymentProof({ claim }: { claim: OutsidePaymentClaim }) {
  return (
    <div className="flex flex-col gap-2 text-white">
      {claim.proof_url ? (
        <a href={claim.proof_url} target="_blank" rel="noreferrer" className="w-fit max-w-full">
          {/* eslint-disable-next-line @next/next/no-img-element -- a private, one-hour link */}
          <img src={claim.proof_url} alt="Payment screenshot, opens full size" className="max-h-64 max-w-full rounded-2xl object-contain" />
        </a>
      ) : <p className="text-sm">No screenshot was added.</p>}
      {claim.reference && <p className="break-words text-sm">Paid {outsidePaymentWay(claim.method)}. ID: {claim.reference}</p>}
    </div>
  );
}
