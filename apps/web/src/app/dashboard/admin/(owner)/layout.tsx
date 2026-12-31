import { notFound } from 'next/navigation';
import { getAuthenticatedUser } from '@/lib/auth';
import { isConsoleOwner } from '@/lib/admin-owner';
import { serviceRoleClient } from '@/lib/service-client';

/**
 * The owner's pages (migration 272). Anyone else is already sent to "not found" by
 * proxy.ts, with the right status; this is the second lock. The authenticator app is
 * asked for by the layout above and by every request these pages make.
 */
export default async function OwnerLayout({ children }: { children: React.ReactNode }) {
  const user = await getAuthenticatedUser();
  const db = serviceRoleClient();
  if (!user || !db || !(await isConsoleOwner(db, user.id))) notFound();
  return children;
}
