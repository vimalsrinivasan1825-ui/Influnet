import type { Metadata } from 'next';
import Link from 'next/link';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { HOW_IT_WORKS, PROFILE_SITE_ORIGIN } from '@influnet/core';
import { PublicCardPage } from '@/components/public-card-page';
import { Avatar } from '@/components/ui/avatar';
import { canHaveApp } from '@/lib/open-app';
import { loadPublicCreator } from '@/lib/public-profile/load-public-creator';
import { OpenAppButtons } from './open-app-buttons';

type Props = { params: Promise<{ username: string }> };

export const metadata: Metadata = { title: 'Send a request | Influnet', robots: { index: false, follow: false } };

/** "Work with me" on a phone: the app first, on this creator. The website still works. */
export default async function WorkWithPage({ params }: Props) {
  const creator = await loadPublicCreator((await params).username);
  if (!creator?.userId || !creator.username) notFound();
  const next = encodeURIComponent(`/dashboard/requests/new?to=${creator.userId}`);
  const phone = canHaveApp((await headers()).get('user-agent'));
  return (
    <PublicCardPage>
      <div className="flex flex-col items-center text-center">
        <Avatar name={creator.name} src={creator.avatarUrl} size="xl" />
        <h1 className="mt-4 text-2xl font-semibold tracking-tight text-content">Work with {creator.name}</h1>
        <p className="mt-2 text-sm text-content-soft">Send a request on Influnet. It is free to join and takes about 2 minutes.</p>
      </div>
      <div className="mt-6 flex flex-col gap-3">
        {phone && <OpenAppButtons username={creator.username} link={`${PROFILE_SITE_ORIGIN}/${creator.username}`} />}
        <Link href={`/signup/business?next=${next}`} className="flex h-11 items-center justify-center text-sm font-semibold text-content underline">Continue on the website</Link>
        <Link href={`/login?next=${next}`} className="text-center text-sm text-content-muted underline">I already have an account</Link>
      </div>
      <ol className="mt-6 space-y-4 border-t border-hairline pt-5">
        {HOW_IT_WORKS.brand.slice(1).map((step, i) => (
          <li key={step.key} className="flex gap-3">
            <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-brand text-sm font-semibold text-white">{i + 1}</span>
            <span className="min-w-0">
              <span className="block font-medium text-content">{step.title}</span>
              <span className="block text-sm text-content-muted">{step.body}</span>
            </span>
          </li>
        ))}
      </ol>
    </PublicCardPage>
  );
}
