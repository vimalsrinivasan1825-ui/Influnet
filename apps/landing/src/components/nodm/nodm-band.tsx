import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import type { Role } from '@/lib/role';

const COPY: Record<Role, { body: string; cta: string }> = {
  creator: {
    body: 'Tell brands where to reach you. One line in your bio, one link, and every collab arrives as a proper request.',
    cta: 'Join #NoDMOnlyInflunet',
  },
  business: {
    body: 'Skip the inbox pile. Send creators a request that says who you are, what you need and what you pay.',
    cta: 'See what it means',
  },
};

// #NoDMOnlyInflunet on the creator and brand pages, linking to /nodm.
export default function NoDmBand({ role }: { role: Role }) {
  const c = COPY[role];
  return (
    <section data-tone="dark" className="bg-brand text-night">
      <div className="mx-auto flex max-w-[1320px] flex-col gap-8 px-4 py-16 sm:px-8 sm:py-20 lg:flex-row lg:items-end lg:justify-between">
        <h2 className="font-display text-[clamp(46px,14vw,60px)] font-extrabold leading-[0.95] tracking-[-0.045em] sm:text-[80px]">
          #NoDM
          <wbr />
          OnlyInflunet
        </h2>
        <div className="max-w-[420px]">
          <p className="text-lg font-medium leading-relaxed">{c.body}</p>
          <Link
            href="/nodm"
            className="mt-6 inline-flex h-14 items-center gap-2 rounded-full bg-night px-7 text-[17px] font-semibold text-white transition-colors hover:bg-white hover:text-night"
          >
            {c.cta}
            <ArrowUpRight className="size-5" aria-hidden />
          </Link>
        </div>
      </div>
    </section>
  );
}
