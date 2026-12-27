'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';
import { cn } from '@/lib/utils';

/** "Projects", and for a creator the switch to their own notebook of other work. */
export function ProjectsHeader({ tab }: { tab: 'influnet' | 'external' }) {
  const [creator, setCreator] = useState(tab === 'external');
  useEffect(() => {
    void createClient().auth.getUser().then(({ data }) => setCreator(data.user?.user_metadata?.role === 'influencer'));
  }, []);
  return (
    <header className="flex flex-col gap-4">
      <h1 className="text-3xl font-extrabold tracking-tight text-content">Projects</h1>
      {creator && (
        <nav aria-label="Kind of project" className="flex rounded-full bg-surface-subtle p-1">
          {([['influnet', 'On Influnet', '/dashboard/projects'], ['external', 'External', '/dashboard/projects/external']] as const).map(([key, label, href]) => (
            <Link key={key} href={href} aria-current={tab === key ? 'page' : undefined} className={cn('flex min-h-11 flex-1 items-center justify-center rounded-full text-base font-bold', tab === key ? 'bg-surface-card text-content shadow-[var(--shadow-card)]' : 'text-content-soft hover:text-content')}>{label}</Link>
          ))}
        </nav>
      )}
    </header>
  );
}
