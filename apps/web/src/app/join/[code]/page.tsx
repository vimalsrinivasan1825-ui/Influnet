import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { APP_STORE_URL, INVITE_STARS, PLAY_STORE_URL } from '@influnet/core';
import { PublicCardPage } from '@/components/public-card-page';
import { Avatar } from '@/components/ui/avatar';
import { inviteByCode } from '@/lib/brand-invites';

type Props = { params: Promise<{ code: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const invite = await inviteByCode((await params).code);
  const title = invite ? `${invite.brand} invited you to Influnet` : 'Influnet';
  const description = 'Join free, verify your Instagram, and they can send you their request.';
  return { title, description, robots: { index: false, follow: false }, openGraph: { title, description } };
}

/** What a creator sees when a business sends them its invite (migration 303). */
export default async function JoinPage({ params }: Props) {
  const invite = await inviteByCode((await params).code);
  if (!invite) notFound();
  const steps = [
    ['Create your free account', 'It takes a few minutes.'],
    [`Verify @${invite.handle}`, `It has to be this Instagram, so they know it is you. You get ${INVITE_STARS} stars.`],
    ['Get their request', `We tell ${invite.brand} that you are here. You decide if you say yes.`],
  ];
  return (
    <PublicCardPage>
      <div className="flex flex-col items-center text-center">
        <Avatar name={invite.brand} src={invite.logo} size="xl" />
        <h1 className="mt-4 text-2xl font-semibold tracking-tight text-content">{invite.brand} wants to work with you</h1>
        <p className="mt-2 text-sm text-content-soft">They invited you to run the project on Influnet, where the request, the agreement and the payment stay in one place.</p>
        {!invite.checked && <p className="mt-3 rounded-xl bg-surface-muted px-3 py-2 text-xs text-content-soft">Influnet has not verified this business yet.</p>}
      </div>
      {invite.joined ? (
        <p className="mt-6 rounded-2xl bg-surface-muted p-4 text-center text-sm text-content">@{invite.handle} is already on Influnet. Log in to see your requests.</p>
      ) : (
        <ol className="mt-6 space-y-4">
          {steps.map(([title, body], i) => (
            <li key={title} className="flex gap-3">
              <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-brand text-sm font-semibold text-white">{i + 1}</span>
              <span className="min-w-0">
                <span className="block break-words font-medium text-content">{title}</span>
                <span className="block text-sm text-content-muted">{body}</span>
              </span>
            </li>
          ))}
        </ol>
      )}
      <div className="mt-6 flex flex-col gap-3">
        {!invite.joined && <Link href="/signup/influencer" className="flex h-12 items-center justify-center rounded-full bg-brand font-semibold text-white hover:opacity-95">Join free</Link>}
        <Link href="/login" className="flex h-12 items-center justify-center rounded-full border border-hairline font-semibold text-content hover:bg-surface-muted">{invite.joined ? 'Log in' : 'I have an account'}</Link>
      </div>
      <p className="mt-5 text-center text-xs text-content-muted">
        Or get the app: <a className="font-medium text-content underline" href={PLAY_STORE_URL}>Google Play</a>, <a className="font-medium text-content underline" href={APP_STORE_URL}>App Store</a>
      </p>
    </PublicCardPage>
  );
}
