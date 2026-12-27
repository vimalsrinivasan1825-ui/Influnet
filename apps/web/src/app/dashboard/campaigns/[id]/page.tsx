'use client';

/**
 * One campaign. A creator reads the brief and applies, or sees where their
 * application stands. The brand that owns it sees who applied first, then the
 * brief, with Edit and Close behind the three dots. The same screen as the
 * app's; what the coloured card says comes from campaign-moment.ts.
 */
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { toast } from 'sonner';
import { ArrowLeft, BadgeCheck, ChevronRight, Heart } from 'lucide-react';
import {
  CAMPAIGN_PLATFORM_NAME, applicationMoment, brandCampaignMoment, campaignDaysLeft, campaignGaps, campaignPay, campaignState, endOfDay,
  type CampaignAct, type CampaignRow,
} from '@influnet/core';
import { apiFetch } from '@/lib/api-client';
import type { CampaignBrand } from '@/lib/business-cards';
import { campaignArt } from '@/lib/campaign-art';
import { rupees } from '@/lib/project-view';
import { useViewer } from '@/lib/use-viewer';
import { cn } from '@/lib/utils';
import { Avatar } from '@/components/ui/avatar';
import { Button, ButtonLink } from '@/components/ui/button';
import { Input, Textarea } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { ReportButton } from '@/components/safety/report-dialog';
import { ApplicantCard, type ApplicantAct, type Application } from '@/components/dashboard/campaign/applicant-card';
import { Art, EmptyBlock } from '@/components/dashboard/campaign/campaign-cards';
import { Dialog } from '@/components/dashboard/project/dialog';
import { MenuItem, MoreMenu } from '@/components/dashboard/project/more-menu';
import { FieldLabel, WideButton } from '@/components/dashboard/project/project-job';
import { NowCard } from '@/components/dashboard/project/project-now';

type Campaign = CampaignRow & { brand?: CampaignBrand | null };
type Open = 'apply' | 'reopen' | 'close' | 'withdraw' | { decline: Application } | null;

const day = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
const inAMonth = () => {
  const d = new Date(Date.now() + 30 * 86_400_000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
/** Waiting for an answer first, then the shortlist, then those already told yes. */
const ORDER: Record<string, number> = { applied: 0, shortlisted: 1, accepted: 2 };
const pill = 'rounded-full px-6 font-bold!';

export default function CampaignPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const viewer = useViewer();
  const [campaign, setCampaign] = useState<Campaign>();
  const [applications, setApplications] = useState<Application[]>([]);
  /** An empty list because nobody applied is not the same as one that failed. */
  const [appsError, setAppsError] = useState<string | null>(null);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [failed, setFailed] = useState<{ text: string; retry: boolean } | null>(null);
  const [open, setOpen] = useState<Open>(useSearchParams().get('apply') === '1' ? 'apply' : null); // `?apply=1` comes from the brand's page
  const [busy, setBusy] = useState<CampaignAct | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [answering, setAnswering] = useState<{ id: string; act: ApplicantAct } | null>(null);
  const [pitch, setPitch] = useState('');
  const [rate, setRate] = useState('');
  const [until, setUntil] = useState(inAMonth);

  const load = useCallback(async () => {
    const [one, apps, saved] = await Promise.all([
      apiFetch<{ campaign: Campaign }>(`/api/campaigns/${id}`),
      apiFetch<{ applications: Application[] }>(`/api/campaigns/${id}/applications`),
      apiFetch<{ items: { id: string; kind: string; target_id: string }[] }>('/api/saved-items'),
    ]);
    if (one.ok && one.data) { setCampaign(one.data.campaign); setFailed(null); }
    else setFailed({ text: one.status === 404 ? 'This campaign is closed or was taken down.' : one.error || 'Could not load this campaign.', retry: one.status !== 404 });
    if (apps.ok && apps.data) { setApplications(apps.data.applications ?? []); setAppsError(null); }
    else setAppsError(apps.error || 'Could not load who applied.');
    if (saved.ok && saved.data) setSavedId(saved.data.items.find((i) => i.kind === 'campaign' && i.target_id === id)?.id ?? null);
  }, [id]);
  useEffect(() => { void load(); }, [load]);

  if (!campaign || !viewer) {
    return (
      <div className="min-h-full bg-surface-card"><div className="mx-auto flex max-w-3xl flex-col gap-5 p-4 sm:p-6">
        {failed ? (
          <div className="flex flex-col items-start gap-4 py-10">
            <h1 className="text-2xl font-extrabold">{failed.text}</h1>
            <div className="flex flex-wrap gap-2">
              {failed.retry && <Button variant="brand" size="xl" className={pill} onClick={() => void load()}>Try again</Button>}
              <ButtonLink href="/dashboard/campaigns" variant="surface" size="xl" className={pill}>See other campaigns</ButtonLink>
            </div>
          </div>
        ) : <><Skeleton className="h-12 w-60" /><Skeleton className="h-64 rounded-[30px]" /><Skeleton className="h-24 rounded-3xl" /></>}
      </div></div>
    );
  }

  const isOwner = campaign.business_user?.id === viewer.id;
  const creator = viewer.role === 'influencer';
  const mine = isOwner ? undefined : applications.find((a) => a.creator?.id === viewer.id);
  const state = campaignState(campaign);
  const days = campaignDaysLeft(campaign.expires_at);
  const brandName = campaign.brand?.name || campaign.business_user?.name || 'Brand';
  const waiting = applications.filter((a) => a.status === 'applied').length;
  const canApply = creator && !isOwner && !mine && state === 'live' && !appsError;
  const moment = isOwner ? brandCampaignMoment(campaign, waiting) : mine ? applicationMoment(mine.status, brandName) : null;
  // Who applied is right below, so the card needs no button to it.
  const card = moment?.primary?.act === 'applicants' ? { ...moment, primary: undefined } : moment;
  const facts = [
    { label: 'Pays', value: campaignPay(campaign.budget_min, campaign.budget_max) ?? 'Ask' },
    { label: 'Apply by', value: state !== 'live' && state !== 'draft' ? 'Closed' : days === 1 ? 'Today' : campaign.expires_at ? day(campaign.expires_at) : 'Any day' },
    ...(campaign.delivery_by ? [{ label: 'Work needed by', value: day(campaign.delivery_by) }] : []),
  ];
  const wants = [
    ...campaign.categories.map((c) => c.charAt(0).toUpperCase() + c.slice(1)),
    ...campaign.platforms.map((p) => CAMPAIGN_PLATFORM_NAME[p] ?? p),
    ...(campaign.follower_min ? [`${campaign.follower_min.toLocaleString('en-IN')}+ followers`] : []),
    ...(campaign.location ? [campaign.location] : []),
  ];

  const show = (next: Open) => { setDialogError(null); setOpen(next); };
  const patch = (body: Record<string, unknown>) => apiFetch(`/api/campaigns/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
  const answerTo = (appId: string, action: string) => apiFetch<{ conversation_id?: string | null }>(`/api/campaigns/${id}/applications/${appId}`, { method: 'PATCH', body: JSON.stringify({ action }) });

  /** One write from a dialog: it closes when that worked and says why when it did not. */
  async function save(run: () => ReturnType<typeof patch>) {
    setSending(true);
    setDialogError(null);
    const res = await run();
    setSending(false);
    if (!res.ok) return setDialogError(res.error || 'That did not go through. Please try again.');
    setOpen(null);
    void load();
  }

  async function openChat(userId: string) {
    const res = await apiFetch<{ conversation: { id: string } }>('/api/conversations', { method: 'POST', body: JSON.stringify({ other_user_id: userId }) });
    if (res.ok && res.data) router.push(`/dashboard/messages?conv=${res.data.conversation.id}`);
    else toast.error(res.error || 'Could not open the chat.');
  }

  async function act(a: CampaignAct) {
    if (busy) return;
    setError(null);
    if (a === 'edit') return router.push(`/dashboard/campaigns/new?id=${id}`);
    if (a === 'reopen') return show('reopen');
    if (a === 'browse') return router.push('/dashboard/campaigns');
    if (a === 'publish') {
      // Not ready, or its last day has passed: go where that is fixed.
      if (campaignGaps(campaign!)) return router.push(`/dashboard/campaigns/new?id=${id}`);
      if (campaign!.expires_at && !days) return show('reopen');
      setBusy('publish');
      const res = await patch({ status: 'live' });
      setBusy(null);
      if (!res.ok) setError(res.error || 'Could not publish this. Please try again.');
      return void load();
    }
    if (a === 'chat' && campaign!.business_user?.id) {
      setBusy('chat');
      await openChat(campaign!.business_user.id);
      setBusy(null);
    }
  }

  async function answer(app: Application, a: ApplicantAct) {
    if (a === 'decline') return show({ decline: app });
    setAnswering({ id: app.id, act: a });
    if (a === 'message') await openChat(app.creator!.id);
    else {
      const res = await answerTo(app.id, a);
      if (!res.ok) toast.error(res.error || 'That did not go through. Please try again.');
      else if (a === 'accept' && res.data?.conversation_id) router.push(`/dashboard/messages?conv=${res.data.conversation_id}`);
      await load();
    }
    setAnswering(null);
  }

  async function toggleSave() {
    setSending(true);
    const res = savedId
      ? await apiFetch(`/api/saved-items?id=${savedId}`, { method: 'DELETE' })
      : await apiFetch('/api/saved-items', { method: 'POST', body: JSON.stringify({ kind: 'campaign', target_id: id }) });
    setSending(false);
    if (!res.ok) toast.error(res.error || 'Could not save this.');
    void load();
  }

  const sorted = [...applications].sort((a, b) => (ORDER[a.status] ?? 9) - (ORDER[b.status] ?? 9));
  const old = sorted.filter((a) => !(a.status in ORDER));
  const applicant = (a: Application) => (
    <ApplicantCard key={a.id} app={a} open={campaign.status === 'live'} busy={answering?.id === a.id ? answering.act : null} onAct={(x) => void answer(a, x)} />
  );
  const problem = dialogError && <p role="alert" className="font-semibold text-danger">{dialogError}</p>;
  const close = () => setOpen(null);
  const declining = open && typeof open === 'object' ? open.decline : null;
  const them = declining?.creator?.name?.split(' ')[0] ?? 'this creator';

  return (
    <div className="min-h-full bg-surface-card">
      <div className="mx-auto flex max-w-3xl flex-col gap-6 p-4 pb-16 sm:p-6">
        <div className="flex items-center justify-between gap-3">
          <Link href="/dashboard/campaigns" aria-label="All campaigns" className="grid size-11 shrink-0 place-items-center rounded-full bg-surface-subtle hover:bg-hairline"><ArrowLeft className="size-5" /></Link>
          {isOwner && state !== 'removed' ? (
            <MoreMenu>
              <MenuItem href={`/dashboard/campaigns/new?id=${id}`}>Edit</MenuItem>
              {state === 'live' && <MenuItem onClick={() => show('reopen')}>Change the last day</MenuItem>}
              <MenuItem href="/dashboard/campaigns/new">Post a new one</MenuItem>
              {campaign.status === 'live' && <MenuItem danger onClick={() => show('close')}>Close this campaign</MenuItem>}
            </MoreMenu>
          ) : creator && (
            <button type="button" aria-pressed={!!savedId} aria-label={savedId ? 'Remove from saved' : 'Save campaign'} disabled={sending} onClick={() => void toggleSave()} className="grid size-11 place-items-center rounded-full bg-surface-subtle hover:bg-hairline"><Heart className={cn('size-5', savedId && 'fill-brand text-brand')} /></button>
          )}
        </div>
        <header className="flex items-center gap-4 sm:gap-6">
          <span className="grid size-24 shrink-0 place-items-center rounded-[28px] bg-surface-subtle sm:size-36"><Art src={campaignArt(campaign.categories, campaign.id)} className="size-3/4" /></span>
          <h1 className="min-w-0 text-balance break-words text-2xl font-extrabold tracking-tight text-content sm:text-4xl">{campaign.title}</h1>
        </header>

        {card ? (
          <NowCard<CampaignAct> moment={card} label={card.turn === 'you' ? 'Your turn' : isOwner ? 'Your campaign' : 'Your application'} busy={busy} error={error} onAct={(a) => void act(a)} />
        ) : state !== 'live' && <p className="rounded-3xl bg-surface-subtle p-5 font-extrabold">This campaign is closed</p>}

        <dl className="flex flex-wrap gap-y-3 rounded-3xl bg-surface-subtle px-2 py-4">
          {facts.map((f) => (
            <div key={f.label} className="min-w-0 px-3 sm:px-5">
              <dt className="text-sm font-semibold text-content-soft">{f.label}</dt>
              <dd className="break-words text-base font-extrabold text-content">{f.value}</dd>
            </div>
          ))}
        </dl>
        {canApply && <WideButton variant="brand" onClick={() => show('apply')}>Apply</WideButton>}
        {creator && !mine && appsError && state === 'live' && <p role="alert" className="text-content-soft">Could not check if you applied. <button type="button" className="font-bold! text-brand-strong hover:underline" onClick={() => void load()}>Try again</button></p>}

        {!isOwner && campaign.brand && <BrandBehind brand={campaign.brand} campaignId={campaign.id} />}

        {mine && (
          <section className="flex flex-col items-start gap-2">
            <h2 className="text-lg font-extrabold">What you sent</h2>
            <p className="whitespace-pre-wrap break-words text-content-soft">{mine.pitch}</p>
            {!!mine.proposed_rate && <p className="font-bold">Your price: {rupees(mine.proposed_rate)}</p>}
            {(mine.status === 'applied' || mine.status === 'shortlisted') && <Button variant="surface" size="xl" className={cn(pill, 'mt-1')} onClick={() => show('withdraw')}>Take it back</Button>}
          </section>
        )}

        {isOwner && state !== 'draft' && (
          <section className="flex flex-col gap-3">
            <h2 className="text-xl font-extrabold">Who applied</h2>
            {appsError ? <div role="alert" className="flex flex-col items-start gap-3"><p>{appsError}</p><Button variant="surface" size="xl" className={pill} onClick={() => void load()}>Try again</Button></div>
              : applications.length === 0 ? <EmptyBlock art="megaphone" title="Nobody yet">{state === 'live' ? 'We tell you as soon as a creator applies.' : 'No creator applied to this one.'}</EmptyBlock>
                : sorted.filter((a) => a.status in ORDER).map(applicant)}
            {old.length > 0 && (
              <details>
                <summary className="flex min-h-12 cursor-pointer items-center rounded-xl font-bold text-content-soft hover:text-content">See {old.length} you said no to or who left</summary>
                <div className="flex flex-col gap-3 pt-2">{old.map(applicant)}</div>
              </details>
            )}
          </section>
        )}

        {campaign.description?.trim() && <section><h2 className="pb-1.5 text-lg font-extrabold">The brief</h2><p className="whitespace-pre-wrap break-words text-content-soft">{campaign.description.trim()}</p></section>}
        {campaign.deliverables?.trim() && <section><h2 className="pb-1.5 text-lg font-extrabold">{isOwner ? 'What they make' : 'What you make'}</h2><p className="whitespace-pre-wrap break-words text-content-soft">{campaign.deliverables.trim()}</p></section>}
        {wants.length > 0 && (
          <section>
            <h2 className="pb-2 text-lg font-extrabold">Who should apply</h2>
            <ul className="flex flex-wrap gap-2">{wants.map((w) => <li key={w} className="rounded-full bg-surface-subtle px-4 py-2 text-sm font-bold">{w}</li>)}</ul>
          </section>
        )}
        {/* Report or block the brand that posted this campaign (App Store 1.2). */}
        {!isOwner && campaign.business_user?.id && (
          <div><ReportButton variant="link" reportedId={campaign.business_user.id} reportedName={brandName} context={{ kind: 'campaign', campaignId: campaign.id }} /></div>
        )}
      </div>

      {open === 'apply' && canApply && (
        <Dialog title="Apply" onClose={close}>
          <form className="flex flex-col gap-4" onSubmit={(e) => {
            e.preventDefault();
            if (pitch.trim().length < 10) return setDialogError('Write a sentence about why you fit.');
            void save(() => apiFetch(`/api/campaigns/${id}/applications`, { method: 'POST', body: JSON.stringify({ pitch: pitch.trim(), proposed_rate: rate ? Number(rate) : undefined }) }));
          }}>
            <FieldLabel label="Why you?"><Textarea autoFocus rows={5} maxLength={2000} value={pitch} onChange={(e) => setPitch(e.target.value)} placeholder="What you would make, and why your followers would care" className="text-base" /></FieldLabel>
            <FieldLabel label="Your price in ₹ (optional)"><Input inputMode="numeric" maxLength={9} value={rate} onChange={(e) => setRate(e.target.value.replace(/[^0-9]/g, ''))} placeholder={campaign.budget_min ? String(campaign.budget_min) : ''} className="text-base" /></FieldLabel>
            {problem}
            <WideButton type="submit" variant="brand" busy={sending}>Send</WideButton>
          </form>
        </Dialog>
      )}
      {open === 'reopen' && (
        <Dialog title="Until when can creators apply?" onClose={close}>
          <FieldLabel label="Last day to apply"><Input type="date" value={until} onChange={(e) => setUntil(e.target.value)} className="text-base" /></FieldLabel>
          {problem}
          <WideButton variant="brand" busy={sending} disabled={!until} onClick={() => (endOfDay(until) < new Date().toISOString() ? setDialogError('That day has passed. Pick a later one.') : void save(() => patch({ status: 'live', expires_at: endOfDay(until) })))}>{state === 'live' ? 'Save' : state === 'draft' ? 'Publish' : 'Open it'}</WideButton>
        </Dialog>
      )}
      {open === 'close' && (
        <Dialog title="Close this campaign?" onClose={close}>
          <p className="text-content-soft">{waiting > 0
            ? `${waiting} ${waiting === 1 ? 'creator is' : 'creators are'} still waiting for an answer. You cannot say yes while it is closed. You can open it again.`
            : 'Creators will not see it any more. You can open it again.'}</p>
          {problem}
          <WideButton variant="destructive" busy={sending} onClick={() => void save(() => patch({ status: 'closed' }))}>Close it</WideButton>
          <WideButton variant="surface" disabled={sending} onClick={close}>Keep it open</WideButton>
        </Dialog>
      )}
      {open === 'withdraw' && mine && (
        <Dialog title="Take your application back?" onClose={close}>
          <p className="text-content-soft">{brandName} will not consider it any more. You cannot apply to this campaign again.</p>
          {problem}
          <WideButton variant="destructive" busy={sending} onClick={() => void save(() => answerTo(mine.id, 'withdraw'))}>Take it back</WideButton>
          <WideButton variant="surface" disabled={sending} onClick={close}>Keep it</WideButton>
        </Dialog>
      )}
      {declining && (
        <Dialog title={`Say no to ${them}?`} onClose={close}>
          <p className="text-content-soft">We tell {them}. You can still put them on the shortlist later.</p>
          {problem}
          <WideButton variant="destructive" busy={sending} onClick={() => void save(() => answerTo(declining.id, 'decline'))}>Say no</WideButton>
          <WideButton variant="surface" disabled={sending} onClick={close}>Go back</WideButton>
        </Dialog>
      )}
    </div>
  );
}

/** Who posted the campaign. Opens the brand's page when it has one. */
function BrandBehind({ brand, campaignId }: { brand: CampaignBrand; campaignId: string }) {
  const look = 'flex items-center gap-4 rounded-[26px] border border-hairline p-4';
  const body = (
    <>
      <Avatar src={brand.logoUrl ?? undefined} name={brand.name} size="xl" />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5 text-base font-extrabold text-content"><span className="truncate">{brand.name}</span>{brand.verified && <BadgeCheck className="size-4.5 shrink-0 text-ok" aria-label="Verified brand" />}</span>
        {(brand.industry || brand.city) && <span className="block truncate text-sm text-content-muted">{[brand.industry, brand.city].filter(Boolean).join(' · ')}</span>}
        {brand.about && <span className="line-clamp-2 text-sm text-content-soft">{brand.about}</span>}
        {brand.username && <span className="text-sm font-bold text-brand-strong">See who they are</span>}
      </span>
      {brand.username && <ChevronRight className="size-5 shrink-0 text-content-muted" />}
    </>
  );
  return brand.username ? <Link href={`/${brand.username}?campaign=${campaignId}`} className={cn(look, 'hover:bg-surface-muted')}>{body}</Link> : <div className={look}>{body}</div>;
}
