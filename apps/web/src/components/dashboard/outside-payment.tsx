'use client';

import { useState } from 'react';
import { Check, ImagePlus, Loader2, Wallet, X } from 'lucide-react';
import { OUTSIDE_PAYMENT_METHODS, outsidePaymentWay, type OutsidePaymentClaim } from '@influnet/core';
import { apiFetch } from '@/lib/api-client';
import { Button } from '@/components/ui/button';

const field = 'w-full rounded-lg border border-hairline-strong bg-surface-card px-3 py-2 text-sm text-content outline-none focus-visible:border-brand';
const TYPES = ['image/jpeg', 'image/png', 'image/webp'];

/** The brand: "I paid another way", with how, a screenshot and a reference. */
export function PaidAnotherWay({ projectId, stageKey, partner, refused, onChanged }: {
  projectId: number | string;
  stageKey: string;
  partner: string;
  /** The last answer, when the creator said the money did not arrive. */
  refused: OutsidePaymentClaim | null;
  onChanged?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [method, setMethod] = useState<string>('upi');
  const [reference, setReference] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send() {
    setBusy(true);
    setError(null);
    try {
      let proof_path: string | undefined;
      if (file) {
        const sign = await apiFetch<{ path: string; upload_url: string }>(`/api/projects/${projectId}/payments/outside/proof`, {
          method: 'POST', body: JSON.stringify({ content_type: file.type }),
        });
        if (!sign.ok || !sign.data) return setError(sign.error || 'Could not start the upload.');
        const put = await fetch(sign.data.upload_url, { method: 'PUT', headers: { 'content-type': file.type }, body: file });
        if (!put.ok) return setError('The screenshot did not upload. Please try again.');
        proof_path = sign.data.path;
      }
      const res = await apiFetch(`/api/projects/${projectId}/payments/outside`, {
        method: 'POST', body: JSON.stringify({ stage_key: stageKey, method, reference: reference.trim() || undefined, proof_path }),
      });
      if (!res.ok) return setError(res.error || 'Could not send this.');
      onChanged?.();
    } catch {
      setError('Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-1 flex flex-col gap-2">
      {refused?.status === 'rejected' && (
        <div className="rounded-lg border border-warn/30 bg-warn/5 px-3 py-2 text-xs text-content">
          <strong>{partner} has not received your payment.</strong> {refused.reject_reason || 'Check it, then send it again.'}
        </div>
      )}
      <Button variant="surface" size="sm" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="w-full lg:w-auto">
        <Wallet /> I paid another way
      </Button>
      {open && (
        <div className="flex flex-col gap-3 rounded-xl border border-hairline bg-surface-card p-3">
          <fieldset className="flex flex-wrap gap-1.5">
            <legend className="mb-1.5 text-xs font-semibold text-content">How did you pay?</legend>
            {OUTSIDE_PAYMENT_METHODS.map((m) => (
              <label key={m.key} className={`cursor-pointer rounded-full border px-3 py-1.5 text-xs font-semibold has-focus-visible:ring-2 has-focus-visible:ring-[var(--brand-ring)] ${method === m.key ? 'border-content bg-content text-surface-card' : 'border-hairline-strong text-content'}`}>
                <input type="radio" name={`method-${stageKey}`} checked={method === m.key} onChange={() => setMethod(m.key)} className="sr-only" />
                {m.label}
              </label>
            ))}
          </fieldset>
          {file ? (
            <div className="flex items-center gap-2 text-xs font-semibold text-content">
              <Check size={14} className="shrink-0 text-ok" /> <span className="min-w-0 flex-1 truncate">{file.name}</span>
              <button type="button" onClick={() => setFile(null)} aria-label="Remove screenshot" className="p-1 text-content-muted"><X size={14} /></button>
            </div>
          ) : (
            <label className="flex cursor-pointer flex-col items-center gap-1 rounded-lg border border-dashed border-hairline-strong px-3 py-4 text-center text-xs font-semibold text-content has-focus-visible:border-brand">
              <ImagePlus size={18} className="text-brand" /> Add a payment screenshot
              <span className="font-normal text-content-muted">Only you and {partner} can see it</span>
              <input
                type="file"
                accept={TYPES.join(',')}
                className="sr-only"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  if (!TYPES.includes(f.type)) setError('Choose a JPG, PNG or WebP picture.');
                  else if (f.size > 20 * 1024 * 1024) setError('That picture is too large. Choose one under 20 MB.');
                  else { setError(null); setFile(f); }
                }}
              />
            </label>
          )}
          <label className="flex flex-col gap-1 text-xs font-semibold text-content">
            Transaction ID (optional)
            <input value={reference} onChange={(e) => setReference(e.target.value)} maxLength={100} className={field} />
          </label>
          <Button variant="brand" size="sm" disabled={busy} onClick={send}>
            {busy && <Loader2 className="animate-spin" />} Send for confirmation
          </Button>
          <span className="text-xs text-content-muted">This step opens when {partner} confirms the money arrived.</span>
          {error && <span role="alert" className="text-xs font-semibold text-warn">{error}</span>}
        </div>
      )}
    </div>
  );
}

/** Waiting for an answer: the creator checks and confirms, the brand can take it back. */
export function PendingClaim({ projectId, claim, isBrand, partner, onChanged }: {
  projectId: number | string;
  claim: OutsidePaymentClaim;
  isBrand: boolean;
  partner: string;
  onChanged?: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState<'ask' | 'confirm' | 'refuse'>('ask');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const money = `₹${claim.amount.toLocaleString('en-IN')}`;

  async function answer(action: 'confirm' | 'reject' | 'withdraw') {
    setBusy(true);
    setError(null);
    const res = await apiFetch(`/api/projects/${projectId}/payments/outside`, {
      method: 'PATCH', body: JSON.stringify({ claim_id: claim.id, action, reason: action === 'reject' ? reason.trim() || undefined : undefined }),
    });
    setBusy(false);
    if (!res.ok) return setError(res.error || 'Could not save this.');
    onChanged?.();
  }

  return (
    <div className="mt-2 flex flex-col gap-2.5 rounded-xl border border-brand/30 bg-surface-card p-3 text-sm">
      <strong className="text-content">{isBrand ? `Waiting for ${partner} to confirm` : `Did you get ${money}?`}</strong>
      <span className="text-xs leading-relaxed text-content-muted">
        {isBrand
          ? `You said you paid ${money} ${outsidePaymentWay(claim.method)}. This step opens when they confirm.`
          : `${partner} says they paid ${outsidePaymentWay(claim.method)}. Check your account before you confirm.`}
        {claim.reference && <> Reference: <span className="font-semibold text-content">{claim.reference}</span></>}
      </span>
      {claim.proof_url && (
        <a href={claim.proof_url} target="_blank" rel="noreferrer" className="block w-fit">
          {/* eslint-disable-next-line @next/next/no-img-element -- a private, one-hour link */}
          <img src={claim.proof_url} alt="Payment screenshot, opens full size" className="max-h-44 rounded-lg border border-hairline object-contain" />
        </a>
      )}
      {isBrand ? (
        <Button variant="surface" size="sm" disabled={busy} onClick={() => answer('withdraw')}>Take it back</Button>
      ) : step === 'refuse' ? (
        <>
          <label className="flex flex-col gap-1 text-xs font-semibold text-content">
            Tell {partner} what is wrong (optional)
            <textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} rows={2} className={field} />
          </label>
          <div className="flex gap-2">
            <Button variant="brand" size="sm" disabled={busy} onClick={() => answer('reject')}>Send</Button>
            <Button variant="surface" size="sm" disabled={busy} onClick={() => setStep('ask')}>Go back</Button>
          </div>
        </>
      ) : step === 'confirm' ? (
        <>
          <span className="text-xs font-semibold text-content">Is the money in your account? You cannot undo this.</span>
          <div className="flex flex-wrap gap-2">
            <Button variant="brand" size="sm" disabled={busy} onClick={() => answer('confirm')}>
              {busy ? <Loader2 className="animate-spin" /> : <Check />} Yes, confirm {money}
            </Button>
            <Button variant="surface" size="sm" disabled={busy} onClick={() => setStep('ask')}>Not yet</Button>
          </div>
        </>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button variant="brand" size="sm" onClick={() => setStep('confirm')}><Check /> Yes, I got it</Button>
          <Button variant="surface" size="sm" onClick={() => setStep('refuse')}>Not received</Button>
        </div>
      )}
      {error && <span role="alert" className="text-xs font-semibold text-warn">{error}</span>}
    </div>
  );
}
