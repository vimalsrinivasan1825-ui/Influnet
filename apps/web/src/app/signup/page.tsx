import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { canHaveApp, creatorInNext } from '@/lib/open-app';
import { creatorUsername } from '@/lib/brand-source';
import SignupChooser from './chooser';

/**
 * "Work with me" on a creator's page comes here with their request form as `next`. On a
 * phone that goes to the app first, on that creator. Decided here, not on the page, so
 * every page design and influnet.io get it without changing their link.
 */
export default async function SignupPage({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  const { next } = await searchParams;
  const id = creatorInNext(typeof next === 'string' ? next : null);
  if (id && canHaveApp((await headers()).get('user-agent'))) {
    const username = await creatorUsername(id);
    if (username) redirect(`/work-with/${encodeURIComponent(username)}`);
  }
  return <SignupChooser />;
}
