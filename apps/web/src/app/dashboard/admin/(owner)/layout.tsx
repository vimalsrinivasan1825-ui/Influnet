import { notFound } from 'next/navigation';
import { getAuthenticatedUser } from '@/lib/auth';
import { isConsoleOwner } from '@/lib/api';
import { serviceRoleClient } from '@/lib/service-client';

/**
 * The owner's pages (migration 272). For anyone else, super admins included,
 * they answer like an address that does not exist. The authenticator app is
 * asked for by the layout above and by every request these pages make.
 */
export default async function OwnerLayout({ children }: { children: React.ReactNode }) {
  const [user, db] = [await getAuthenticatedUser(), serviceRoleClient()];
  if (!user || !db || !(await isConsoleOwner(db, user.id))) notFound();
  return children;
}
