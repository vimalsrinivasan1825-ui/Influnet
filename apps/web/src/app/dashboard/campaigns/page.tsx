'use client';

/**
 * Campaigns. A creator finds work here and comes back to what they applied to
 * and saved; a brand sees its own first, the one that needs an answer on top.
 * The same screen as the app's Campaigns tab.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Loader2, Plus, Search, X } from 'lucide-react';
import {
  APPLICATION_WORD, CAMPAIGN_TOPICS, brandCampaignMoment, campaignBrandName, campaignDaysLabel, campaignDaysLeft, campaignPay, campaignState,
  type CampaignRow,
} from '@influnet/core';
import { apiFetch } from '@/lib/api-client';
import { topicArt } from '@/lib/campaign-art';
import { useViewer, type Viewer } from '@/lib/use-viewer';
import { cn } from '@/lib/utils';
import { Button, ButtonLink } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { ApprovalNote, Art, CampaignLine, CampaignTile, EmptyBlock } from '@/components/dashboard/campaign/campaign-cards';
import { NowCard } from '@/components/dashboard/project/project-now';

type Tab = 'browse' | 'applied' | 'saved' | 'mine';
interface Page { campaigns: CampaignRow[]; total?: number }

const TABS: Record<'creator' | 'brand', [Tab, string][]> = {
  creator: [['browse', 'Find work'], ['applied', 'Applied'], ['saved', 'Saved']],
  brand: [['mine', 'My campaigns'], ['browse', 'Everyone']],
};
const pill = 'rounded-full px-6 font-bold!';

export default function CampaignsPage() {
  const viewer = useViewer();
  const [picked, setPicked] = useState<Tab | null>(null);
  const tabs = TABS[viewer?.role === 'business_owner' ? 'brand' : 'creator'];
  const tab = picked ?? tabs[0][0];
  return (
    <div className="min-h-full bg-surface-card">
      <div className="mx-auto flex max-w-4xl flex-col gap-6 p-4 pb-16 sm:p-6">
        <h1 className="text-3xl font-extrabold tracking-tight text-content">Campaigns</h1>
        {!viewer ? <Loading /> : (
          <>
            <div role="group" aria-label="Which campaigns" className="flex rounded-full bg-surface-subtle p-1">
              {tabs.map(([key, label]) => (
                <button key={key} type="button" aria-pressed={tab === key} onClick={() => setPicked(key)} className={cn('min-h-11 flex-1 rounded-full px-1 text-base font-bold!', tab === key ? 'bg-surface-card text-content shadow-[var(--shadow-card)]' : 'text-content-soft hover:text-content')}>{label}</button>
              ))}
            </div>
            {tab === 'browse' ? <Browse /> : tab === 'mine' ? <Mine viewer={viewer} /> : <Own key={tab} kind={tab} onBrowse={() => setPicked('browse')} />}
          </>
        )}
      </div>
    </div>
  );
}

const Loading = () => <><Skeleton className="h-28 rounded-3xl" /><Skeleton className="h-28 rounded-3xl" /></>;
const Failed = ({ error, retry }: { error: string; retry: () => void }) => (
  <div role="alert" className="flex flex-col items-start gap-3 py-6"><p className="text-lg font-bold">{error}</p><Button variant="surface" size="xl" className={pill} onClick={retry}>Try again</Button></div>
);

function useList(query: string) {
  const [list, setList] = useState<CampaignRow[]>();
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    setError(null);
    const res = await apiFetch<Page>(`/api/campaigns?${query}`);
    if (res.ok && res.data) setList(res.data.campaigns ?? []);
    else setError(res.error || 'Could not load campaigns.');
  }, [query]);
  useEffect(() => { void load(); }, [load]);
  return { list, error, load };
}

/** A creator's applied or saved campaigns. */
function Own({ kind, onBrowse }: { kind: 'applied' | 'saved'; onBrowse: () => void }) {
  const { list, error, load } = useList(`${kind}=true&limit=50`);
  if (error) return <Failed error={error} retry={() => void load()} />;
  if (!list) return <Loading />;
  if (list.length === 0) {
    return (
      <EmptyBlock art={kind === 'applied' ? 'plane' : 'gift'} title={kind === 'applied' ? 'Nothing sent yet' : 'Nothing saved yet'} action={<Button variant="brand" size="xl" className={pill} onClick={onBrowse}>Find work</Button>}>
        {kind === 'applied' ? 'Campaigns you apply to show up here, with the answer.' : 'Press the heart on a campaign to keep it here.'}
      </EmptyBlock>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      {list.map((c) => {
        const mine = c.my_application?.status;
        const days = campaignDaysLeft(c.expires_at);
        const rate = c.my_application?.proposed_rate;
        return (
          <CampaignLine
            key={c.id} campaign={c}
            meta={[campaignBrandName(c), rate ? `₹${rate.toLocaleString('en-IN')}` : campaignPay(c.budget_min, c.budget_max)].filter(Boolean).join(' · ')}
            status={mine ? APPLICATION_WORD[mine] ?? 'Sent' : days ? campaignDaysLabel(days) : 'Open'}
            loud={mine === 'accepted' || mine === 'shortlisted'}
          />
        );
      })}
    </div>
  );
}

/** The brand's own. The one that needs an answer is the big card on top. */
function Mine({ viewer }: { viewer: Viewer }) {
  const { list, error, load } = useList('mine=true&limit=50');
  if (error) return <Failed error={error} retry={() => void load()} />;
  if (!list) return <Loading />;
  const all = list.map((c) => ({ c, m: brandCampaignMoment(c, c.waiting ?? 0) }));
  const over = (c: CampaignRow) => ['closed', 'removed'].includes(campaignState(c));
  // Pitches waiting come first, then a draft or one that ran out, then the rest.
  const rank = ({ c, m }: (typeof all)[number]) => (campaignState(c) === 'live' && c.waiting ? 0 : m.turn === 'you' ? 1 : 2);
  const live = all.filter(({ c }) => !over(c)).sort((a, b) => rank(a) - rank(b));
  const done = all.filter(({ c }) => over(c));
  const next = live[0]?.m.turn === 'you' ? live[0] : null;
  const rest = next ? live.slice(1) : live;
  const line = ({ c, m }: (typeof all)[number]) => <CampaignLine key={c.id} campaign={c} meta={campaignPay(c.budget_min, c.budget_max) ?? ''} status={m.title} loud={m.turn === 'you'} />;
  const create = <ButtonLink href="/dashboard/campaigns/new" variant={all.length ? 'surface' : 'brand'} size="xl" className={cn(pill, 'w-fit')}><Plus /> New campaign</ButtonLink>;
  const allowed = !viewer.approval || viewer.approval === 'approved';
  return (
    <>
      {next && (
        <NowCard
          moment={next.m} label="Your turn" title={next.m.title} line={next.c.title}
          action={<Link href={`/dashboard/campaigns/${next.c.id}`} className="inline-flex min-h-12 w-fit items-center rounded-full bg-white px-8 text-base font-bold text-content hover:opacity-90 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-white">Open</Link>}
        />
      )}
      {all.length === 0 && (
        <EmptyBlock art="megaphone" title="Let creators come to you" action={allowed ? create : undefined}>Say what you need and what you pay. Creators who like it apply, and you choose.</EmptyBlock>
      )}
      {!allowed ? <ApprovalNote status={viewer.approval!} /> : all.length > 0 && create}
      {rest.length > 0 && <section className="flex flex-col gap-3"><h2 className="font-bold text-content-soft">{next ? 'Also going on' : 'Going on'}</h2>{rest.map(line)}</section>}
      {done.length > 0 && <section className="flex flex-col gap-3"><h2 className="font-bold text-content-soft">Closed</h2>{done.map(line)}</section>}
    </>
  );
}

/** Everything open right now. The search runs on the server, over every campaign. */
function Browse() {
  const [query, setQuery] = useState('');
  const [page, setPage] = useState<Page>();
  const [error, setError] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  /** Bumped per request, so a slow answer cannot replace a newer one. */
  const asked = useRef(0);
  const word = query.trim();

  const load = useCallback(async (q: string, offset = 0) => {
    const id = ++asked.current;
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (offset) params.set('offset', String(offset));
    const res = await apiFetch<Page>(`/api/campaigns?${params}`);
    if (id !== asked.current) return;
    setMore(false);
    if (!res.ok || !res.data) return setError(res.error || 'Could not load campaigns.');
    const got = res.data;
    setError(null);
    setPage((p) => {
      if (!offset || !p) return got;
      const have = new Set(p.campaigns.map((c) => c.id));
      return { total: got.total, campaigns: [...p.campaigns, ...got.campaigns.filter((c) => !have.has(c.id))] };
    });
  }, []);
  useEffect(() => {
    const timer = setTimeout(() => void load(word), word ? 300 : 0);
    return () => clearTimeout(timer);
  }, [load, word]);

  const list = page?.campaigns ?? [];
  return (
    <>
      <div className="relative">
        <Search className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-content-muted" />
        <Input aria-label="Search campaigns" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Food, sarees, Chennai" className="h-13 rounded-full px-12 text-base" />
        {query && <button type="button" aria-label="Clear search" onClick={() => setQuery('')} className="absolute right-1 top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-full text-content-muted hover:text-content"><X className="size-5" /></button>}
      </div>
      {/* A topic runs as a real search, so the box always shows what produced the results. */}
      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0">
        {CAMPAIGN_TOPICS.map((t) => {
          const on = word.toLowerCase() === t;
          return (
            <button key={t} type="button" aria-pressed={on} onClick={() => setQuery(on ? '' : t)} className={cn('flex w-21 shrink-0 flex-col items-center gap-1 rounded-3xl border-2 px-1 py-2.5 text-sm font-bold! capitalize sm:flex-1', on ? 'border-brand! bg-brand-soft text-brand-strong' : 'border-transparent! bg-surface-subtle text-content-soft hover:bg-hairline')}>
              <Art src={topicArt(t)} className="size-11" />{t}
            </button>
          );
        })}
      </div>
      {error && !list.length ? <Failed error={error} retry={() => void load(word)} /> : !page ? <Loading /> : list.length === 0 ? (
        <EmptyBlock art={word ? 'search' : 'megaphone'} title={word ? `Nothing for “${word}”` : 'Nothing open right now'} action={word ? <Button variant="surface" size="xl" className={pill} onClick={() => setQuery('')}>Show everything</Button> : undefined}>
          {word ? 'Try a shorter word, or pick a topic above.' : 'New campaigns show up here as brands post them.'}
        </EmptyBlock>
      ) : (
        <>
          {word && <p aria-live="polite" className="text-sm text-content-muted">{page.total ?? list.length} for “{word}”</p>}
          <div className="grid grid-cols-2 gap-x-3.5 gap-y-6 sm:grid-cols-3">{list.map((c) => <CampaignTile key={c.id} campaign={c} />)}</div>
          {error && <p role="alert" className="font-semibold text-danger">{error}</p>}
          {(page.total ?? 0) > list.length && <Button variant="surface" size="xl" className={cn(pill, 'mx-auto')} disabled={more} onClick={() => { setMore(true); void load(word, list.length); }}>{more && <Loader2 className="animate-spin" />} Show more</Button>}
        </>
      )}
    </>
  );
}
