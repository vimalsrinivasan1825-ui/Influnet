import type { Metadata } from 'next';
import Link from 'next/link';
import ReadingShell from '@/components/site/reading-shell';
import { POSTS, postDate } from '@/lib/blog-data';

const DESCRIPTION = 'Practical guides for creators and brands: replying to brands, agreeing terms and getting collabs out of the DMs.';

export const metadata: Metadata = {
  title: 'Influnet blog: brand collabs, made simpler',
  description: DESCRIPTION,
  alternates: { canonical: '/blog' },
  openGraph: { title: 'Influnet blog', description: DESCRIPTION, type: 'website', url: '/blog', images: ['/nodm/share.png'] },
  twitter: { card: 'summary_large_image', title: 'Influnet blog', description: DESCRIPTION, images: ['/nodm/share.png'] },
};

export default function BlogPage() {
  return (
    <ReadingShell>
      <div className="mx-auto max-w-[1240px] px-4 pb-24 pt-14 sm:px-8 sm:pb-32 sm:pt-20">
        <h1 className="max-w-[820px] font-display text-5xl font-bold leading-[0.98] tracking-[-0.04em] sm:text-7xl">
          Brand collabs, made simpler
        </h1>
        <ul className="mt-14 border-t border-line-strong">
          {POSTS.map((p) => (
            <li key={p.slug} className="border-b border-line-strong">
              <Link href={`/blog/${p.slug}`} className="group grid gap-3 py-8 sm:py-10 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] lg:gap-16">
                <h2 className="font-display text-[28px] font-bold leading-[1.1] tracking-[-0.03em] group-hover:underline sm:text-4xl">{p.title}</h2>
                <div>
                  <p className="text-lg leading-relaxed text-ink-soft">{p.description}</p>
                  <p className="mt-3 text-[15px] text-ink-soft">
                    <time dateTime={p.date}>{postDate(p.date)}</time>, {p.minutes} min read
                  </p>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </ReadingShell>
  );
}
