'use client';

/** Receipts and invoices, and the two that can be made here. */
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import { FileText, Loader2 } from 'lucide-react';
import { apiFetch, getAuthToken } from '@/lib/api-client';
import { useEntitlements } from '@/lib/hooks/use-entitlements';
import { shortDay } from '@/lib/project-view';
import { Button } from '@/components/ui/button';

interface Doc { id: string; kind: string; number: string; issued_at: string; cancelled_at?: string | null }
const NAMES: Record<string, string> = { receipt: 'Receipt', proforma: 'Proforma', tax_invoice: 'Tax invoice' };

/** A plain link cannot carry the sign-in header, so fetch the PDF and open that. */
async function openPdf(projectId: string, docId: string) {
  const token = await getAuthToken();
  const res = await fetch(`/api/projects/${projectId}/documents/${docId}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!res.ok) return void toast.error('Could not open that document.');
  const url = URL.createObjectURL(await res.blob());
  window.open(url, '_blank');
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export function ProjectDocuments({ projectId }: { projectId: string }) {
  const [docs, setDocs] = useState<Doc[]>([]);
  const [issuing, setIssuing] = useState<string | null>(null);
  const { entitlements: ent } = useEntitlements();
  const limit = ent?.subscriptionsEnabled && typeof ent.limits.invoicesPerMonth === 'number' ? ent.limits.invoicesPerMonth : null;
  const used = ent?.usage.invoicesThisMonth ?? 0;
  const full = limit !== null && used >= limit;

  const load = useCallback(async () => {
    const res = await apiFetch<{ documents: Doc[] }>(`/api/projects/${projectId}/documents`);
    if (res.ok && res.data) setDocs(res.data.documents ?? []);
  }, [projectId]);
   
  useEffect(() => { void load(); }, [load]);

  async function issue(kind: 'proforma' | 'tax_invoice') {
    setIssuing(kind);
    const res = await apiFetch(`/api/projects/${projectId}/documents`, { method: 'POST', body: JSON.stringify({ kind }) });
    setIssuing(null);
    if (res.ok) void load();
    else toast.error(res.error || 'Could not make this document.');
  }

  return (
    <div className="flex flex-col gap-3">
      {docs.length > 0 && (
        <ul className="divide-y divide-hairline">
          {docs.map((d) => (
            <li key={d.id}>
              <button type="button" onClick={() => void openPdf(projectId, d.id)} className="flex min-h-14 w-full items-center gap-3 text-left hover:opacity-75">
                <FileText className="size-5 shrink-0 text-content-muted" />
                <span className="min-w-0 flex-1"><span className="block font-bold">{NAMES[d.kind] ?? d.kind}{d.cancelled_at && <span className="text-danger"> (cancelled)</span>}</span><span className="block truncate text-sm text-content-muted">{d.number}</span></span>
                <span className="text-sm text-content-muted">{shortDay(d.issued_at)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-2">
        {(['proforma', 'tax_invoice'] as const).map((k) => (
          <Button key={k} variant="surface" size="xl" className="rounded-full" disabled={!!issuing || full} onClick={() => issue(k)}>
            {issuing === k ? <Loader2 className="animate-spin" /> : <FileText />} Make a {NAMES[k].toLowerCase()}
          </Button>
        ))}
      </div>
      {limit !== null && (
        <p className="text-sm text-content-muted">
          {used} of {limit} invoices this month.{full && <> <Link href="/dashboard/billing" className="font-semibold text-brand-strong hover:underline">Get more with Pro</Link></>}
        </p>
      )}
    </div>
  );
}
