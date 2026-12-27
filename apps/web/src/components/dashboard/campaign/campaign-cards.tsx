'use client';

/** How a campaign looks in a list: a row in your own, a picture tile on the board. */
import type { ReactNode } from 'react';
import Link from 'next/link';
import { campaignBrandName, campaignDaysLeft, campaignPay, type CampaignRow } from '@influnet/core';
import { artSrc, campaignArt } from '@/lib/campaign-art';
import { cn } from '@/lib/utils';
import { PlatformMark } from '@/components/dashboard/platform-mark';

export function Art({ src, className }: { src: string; className?: string }) {
  // eslint-disable-next-line @next/next/no-img-element -- a fixed 20 KB picture
  return <img src={src} alt="" className={cn('object-contain', className)} />;
}

export function CampaignLine({ campaign: c, meta, status, loud }: { campaign: CampaignRow; meta: string; status: string; loud?: boolean }) {
  return (
    <Link href={`/dashboard/campaigns/${c.id}`} className="flex items-center gap-4 rounded-[26px] border border-hairline p-3.5 transition-colors hover:border-hairline-strong hover:bg-surface-muted">
      <span className="grid size-[72px] shrink-0 place-items-center rounded-3xl bg-surface-subtle"><Art src={campaignArt(c.categories, c.id)} className="size-13" /></span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="line-clamp-2 text-base font-extrabold text-content">{c.title}</span>
        {meta && <span className="truncate text-sm text-content-muted">{meta}</span>}
        <span className={cn('text-sm font-bold', loud ? 'text-brand-strong' : 'text-content-soft')}>{status}</span>
      </span>
    </Link>
  );
}

export function CampaignTile({ campaign: c }: { campaign: CampaignRow }) {
  const days = campaignDaysLeft(c.expires_at);
  return (
    <Link href={`/dashboard/campaigns/${c.id}`} className="group flex min-w-0 flex-col gap-2.5">
      <span className="relative grid aspect-square place-items-center rounded-[28px] bg-surface-subtle transition-colors group-hover:bg-hairline">
        <Art src={campaignArt(c.categories, c.id)} className="size-3/5 transition-transform group-hover:scale-105 motion-reduce:transform-none" />
        {/* Only when it is close: a badge on every tile stops meaning anything. */}
        {days !== null && days <= 7 && <span className="absolute left-2.5 top-2.5 rounded-full bg-surface-card px-2.5 py-1 text-xs font-bold text-content">{days === 1 ? 'Last day' : `${days} days left`}</span>}
        <span className="absolute right-2.5 top-2.5 flex gap-1">{c.platforms.slice(0, 1).map((p) => <PlatformMark key={p} platform={p} size={26} />)}</span>
      </span>
      <span className="flex min-w-0 flex-col px-1">
        <span className="line-clamp-2 text-base font-extrabold leading-snug text-content">{c.title}</span>
        <span className="truncate text-sm text-content-muted">{campaignBrandName(c)}</span>
        {campaignPay(c.budget_min, c.budget_max) && <span className="text-sm font-bold text-content">{campaignPay(c.budget_min, c.budget_max)}</span>}
      </span>
    </Link>
  );
}

export function EmptyBlock({ art, title, children, action }: { art: string; title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-[30px] bg-surface-subtle px-6 py-12 text-center">
      <Art src={artSrc(art)} className="size-28" />
      <h2 className="text-balance text-2xl font-extrabold text-content">{title}</h2>
      <p className="max-w-sm text-content-soft">{children}</p>
      {action}
    </div>
  );
}

/** Why a brand cannot post yet. The server refuses it, so say it before the form is filled in. */
export function ApprovalNote({ status }: { status: string }) {
  const no = status === 'rejected';
  return (
    <div className="flex flex-col gap-1 rounded-3xl bg-surface-subtle p-5">
      <p className="font-extrabold text-content">{no ? 'Your business was not approved' : 'We are still checking your business'}</p>
      <p className="text-content-soft">{no ? 'You cannot post a campaign. Write to support if this looks wrong.' : 'You can post a campaign as soon as it is approved, usually in 1 to 2 working days.'}</p>
      {no && <Link href="/dashboard/support" className="mt-1 w-fit font-bold text-brand-strong hover:underline">Write to support</Link>}
    </div>
  );
}
