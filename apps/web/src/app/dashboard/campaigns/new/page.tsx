'use client';

/**
 * Post a campaign, or with `?id=` change one. The same form as the app
 * (apps/mobile/app/campaigns/new.tsx); its rules are in campaign-moment.ts.
 */
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowLeft, ChevronDown } from 'lucide-react';
import {
  CAMPAIGN_PLATFORMS, CAMPAIGN_PLATFORM_NAME, CAMPAIGN_TOPICS, EMPTY_CAMPAIGN, campaignBody, campaignFormOf, campaignFormProblem, campaignState,
  type CampaignForm, type CampaignRow, type CampaignState,
} from '@influnet/core';
import { apiFetch } from '@/lib/api-client';
import { topicArt } from '@/lib/campaign-art';
import { useViewer } from '@/lib/use-viewer';
import { Button } from '@/components/ui/button';
import { CityInput } from '@/components/ui/city-input';
import { Input, Textarea } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { ApprovalNote, Art } from '@/components/dashboard/campaign/campaign-cards';
import { PlatformMark } from '@/components/dashboard/platform-mark';
import { FieldLabel, WideButton } from '@/components/dashboard/project/project-job';

const digits = (v: string) => v.replace(/[^0-9]/g, '');

export default function CampaignFormPage() {
  const router = useRouter();
  const id = useSearchParams().get('id');
  const viewer = useViewer();
  const [form, setForm] = useState<CampaignForm>(EMPTY_CAMPAIGN);
  const [state, setState] = useState<CampaignState>('draft');
  const [loaded, setLoaded] = useState(!id);
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, setBusy] = useState<'publish' | 'save' | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** The draft made by a publish that then failed: a second click must not make another. */
  const [made, setMade] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!id) return;
    setFailed(null);
    const res = await apiFetch<{ campaign: CampaignRow }>(`/api/campaigns/${id}`);
    const c = res.data?.campaign;
    if (!res.ok || !c) return setFailed(res.error || 'Could not load this campaign.');
    setForm(campaignFormOf(c));
    setState(campaignState(c));
    setLoaded(true);
  }, [id]);
  useEffect(() => { void load(); }, [load]);

  const set = <K extends keyof CampaignForm>(key: K, value: CampaignForm[K]) => { setForm((f) => ({ ...f, [key]: value })); setError(null); };
  const toggle = (key: 'platforms' | 'categories', v: string) => set(key, form[key].includes(v) ? form[key].filter((x) => x !== v) : [...form[key], v]);
  const draft = state === 'draft';

  async function send(publish: boolean) {
    if (busy) return;
    // One that creators can already see must stay complete.
    const problem = campaignFormProblem(form, publish || !draft);
    if (problem) return setError(problem);
    setBusy(publish ? 'publish' : 'save');
    setError(null);
    const target = id ?? made;
    const res = await apiFetch<{ campaign: { id: string } }>(target ? `/api/campaigns/${target}` : '/api/campaigns', {
      method: target ? 'PATCH' : 'POST',
      body: JSON.stringify({ ...campaignBody(form, !!target), ...(target && publish ? { status: 'live' } : {}) }),
    });
    const saved = target ?? res.data?.campaign?.id;
    if (!res.ok || !saved) { setBusy(null); return setError(res.error || 'Could not save this.'); }
    if (publish && !target) {
      setMade(saved);
      const live = await apiFetch(`/api/campaigns/${saved}`, { method: 'PATCH', body: JSON.stringify({ status: 'live' }) });
      if (!live.ok) { setBusy(null); return setError(`Saved as a draft, but not published. ${live.error || 'Please try again.'}`); }
    }
    router.replace(`/dashboard/campaigns/${saved}`);
  }

  const blocked = !id && viewer?.approval && viewer.approval !== 'approved' ? viewer.approval : null;

  return (
    <div className="min-h-full bg-surface-card">
      <div className="mx-auto flex max-w-2xl flex-col gap-8 p-4 pb-16 sm:p-6">
        <header className="flex items-center gap-3">
          <Link href={id ? `/dashboard/campaigns/${id}` : '/dashboard/campaigns'} aria-label="Back" className="grid size-11 shrink-0 place-items-center rounded-full bg-surface-subtle hover:bg-hairline"><ArrowLeft className="size-5" /></Link>
          <h1 className="text-2xl font-extrabold tracking-tight text-content">{id ? 'Edit campaign' : 'New campaign'}</h1>
        </header>
        {blocked ? <ApprovalNote status={blocked} />
          : failed ? <div role="alert" className="flex flex-col items-start gap-3"><p className="text-lg font-bold">{failed}</p><Button variant="surface" size="xl" onClick={() => void load()}>Try again</Button></div>
            : !loaded ? <><Skeleton className="h-24 rounded-3xl" /><Skeleton className="h-40 rounded-3xl" /></> : (
              <form className="flex flex-col gap-8" onSubmit={(e) => { e.preventDefault(); void send(draft); }}>
                <Ask id="c-title" title="What is it called?">
                  <Input id="c-title" value={form.title} onChange={(e) => set('title', e.target.value)} placeholder="Pongal saree reels" maxLength={200} className="text-base" />
                </Ask>
                <Ask id="c-work" title="What should they make?" note="One full sentence at least.">
                  <Textarea id="c-work" rows={3} value={form.deliverables} onChange={(e) => set('deliverables', e.target.value)} placeholder="1 reel of 30 seconds and 2 stories, wearing the saree we send you" maxLength={4000} className="text-base" />
                </Ask>

                <Choices title="Where will it be posted?">
                  <div className="flex flex-wrap gap-2">
                    {CAMPAIGN_PLATFORMS.map((p) => (
                      <label key={p} className="flex min-h-12 cursor-pointer items-center gap-2.5 rounded-full border-2 border-hairline pl-3 pr-5 text-base font-bold has-checked:border-brand! has-checked:bg-brand-soft has-focus-visible:ring-3 has-focus-visible:ring-[var(--brand-ring)]">
                        <input type="checkbox" className="sr-only" checked={form.platforms.includes(p)} onChange={() => toggle('platforms', p)} />
                        <PlatformMark platform={p} size={24} /> {CAMPAIGN_PLATFORM_NAME[p]}
                      </label>
                    ))}
                  </div>
                </Choices>

                <Choices title="What is it about?" note="Creators in these topics find it first.">
                  <div className="grid grid-cols-4 gap-2.5 sm:gap-3">
                    {CAMPAIGN_TOPICS.map((c) => (
                      <label key={c} className="flex min-w-0 cursor-pointer flex-col items-center gap-1 rounded-3xl border-2 border-transparent! bg-surface-subtle px-1 py-3 text-xs font-bold capitalize text-content-soft hover:bg-hairline has-checked:border-brand! has-checked:bg-brand-soft has-checked:text-brand-strong has-focus-visible:ring-3 has-focus-visible:ring-[var(--brand-ring)] sm:text-sm">
                        <input type="checkbox" className="sr-only" checked={form.categories.includes(c)} onChange={() => toggle('categories', c)} />
                        <Art src={topicArt(c)} className="size-12 sm:size-16" />{c}
                      </label>
                    ))}
                  </div>
                </Choices>

                <Choices title="What do you pay?" note="In rupees, for one creator. Campaigns with a price get more answers.">
                  <div className="flex gap-3">
                    <FieldLabel label="From"><Input inputMode="numeric" value={form.budgetMin} onChange={(e) => set('budgetMin', digits(e.target.value))} placeholder="5000" className="text-base" /></FieldLabel>
                    <FieldLabel label="Up to"><Input inputMode="numeric" value={form.budgetMax} onChange={(e) => set('budgetMax', digits(e.target.value))} placeholder="25000" className="text-base" /></FieldLabel>
                  </div>
                </Choices>

                <details open={!!id} className="group border-t border-hairline">
                  <summary className="flex min-h-16 cursor-pointer list-none items-center gap-3 rounded-xl focus-visible:outline-2 focus-visible:outline-brand [&::-webkit-details-marker]:hidden">
                    <span className="flex-1"><span className="block text-lg font-extrabold">More details</span><span className="text-sm text-content-muted">All optional: your story, dates, city, followers</span></span>
                    <ChevronDown className="size-5 text-content-muted transition-transform group-open:rotate-180" />
                  </summary>
                  <div className="flex flex-col gap-4 pt-2">
                    <FieldLabel label="About the campaign"><Textarea rows={4} value={form.description} onChange={(e) => set('description', e.target.value)} placeholder="Your product, who it is for, the feeling you want" maxLength={4000} className="text-base" /></FieldLabel>
                    <div className="flex flex-col gap-4 sm:flex-row">
                      <FieldLabel label="Last day to apply"><Input type="date" value={form.lastDay} onChange={(e) => set('lastDay', e.target.value)} className="text-base" /></FieldLabel>
                      <FieldLabel label="Work needed by"><Input type="date" value={form.deliveryBy} onChange={(e) => set('deliveryBy', e.target.value)} className="text-base" /></FieldLabel>
                    </div>
                    <div className="flex flex-col gap-4 sm:flex-row">
                      <FieldLabel label="City"><CityInput value={form.location} onChange={(v) => set('location', v)} placeholder="Anywhere" /></FieldLabel>
                      <FieldLabel label="Followers, at least"><Input inputMode="numeric" value={form.followerMin} onChange={(e) => set('followerMin', digits(e.target.value))} placeholder="Any" className="text-base" /></FieldLabel>
                    </div>
                  </div>
                </details>

                <div className="flex flex-col gap-2.5">
                  {error && <p role="alert" className="font-semibold text-danger">{error}</p>}
                  <WideButton type="submit" variant="brand" busy={busy === (draft ? 'publish' : 'save')} disabled={!!busy}>{draft ? 'Publish' : 'Save changes'}</WideButton>
                  {draft && <WideButton type="button" variant="surface" busy={busy === 'save'} disabled={!!busy} onClick={() => void send(false)}>Keep as a draft</WideButton>}
                  {draft && <p className="text-center text-sm text-content-muted">Creators see it as soon as you publish.{form.lastDay ? '' : ' It stays open for about a month.'}</p>}
                </div>
              </form>
            )}
      </div>
    </div>
  );
}

const Heading = ({ title, note }: { title: string; note?: string }) => (
  <><span className="block text-lg font-extrabold text-content">{title}</span>{note && <span className="block text-sm font-normal text-content-muted">{note}</span>}</>
);
function Ask({ id, title, note, children }: { id: string; title: string; note?: string; children: React.ReactNode }) {
  return <div className="flex flex-col gap-2.5"><label htmlFor={id}><Heading title={title} note={note} /></label>{children}</div>;
}
function Choices({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return <fieldset className="min-w-0"><legend className="pb-2.5"><Heading title={title} note={note} /></legend>{children}</fieldset>;
}
