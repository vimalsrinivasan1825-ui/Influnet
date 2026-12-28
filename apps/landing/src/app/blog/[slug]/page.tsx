import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import ReadingShell from '@/components/site/reading-shell';
import CopyQuote from '@/components/blog/copy-quote';
import { SIGNUP_URL } from '@/components/site/links';
import { POSTS, postBySlug, postDate, type Block } from '@/lib/blog-data';
import { SITE_URL } from '@/lib/site';

type Props = { params: Promise<{ slug: string }> };

export const dynamicParams = false;
export const generateStaticParams = () => POSTS.map((p) => ({ slug: p.slug }));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const post = postBySlug((await params).slug);
  if (!post) return {};
  const { title, description, date } = post;
  const url = `/blog/${post.slug}`;
  return {
    title: `${title} | Influnet`,
    description,
    alternates: { canonical: url },
    openGraph: { title, description, url, type: 'article', publishedTime: date, images: ['/nodm/share.png'] },
    twitter: { card: 'summary_large_image', title, description, images: ['/nodm/share.png'] },
  };
}

function Part({ block }: { block: Block }) {
  if ('h' in block) return <h2 className="mb-3 mt-12 font-display text-[28px] font-bold leading-tight tracking-[-0.025em] sm:text-[32px]">{block.h}</h2>;
  if ('p' in block) return <p className="mt-4">{block.p}</p>;
  if ('quote' in block) return <CopyQuote text={block.quote} />;
  return (
    <ul className="mt-4 list-disc space-y-2.5 pl-6 marker:text-brand">
      {block.list.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  );
}

export default async function PostPage({ params }: Props) {
  const post = postBySlug((await params).slug);
  if (!post) notFound();

  // Tells search engines this is an article. Our own text only, and "<" is
  // escaped so it can never close the script tag.
  const jsonLd = JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'BlogPosting',
    headline: post.title,
    description: post.description,
    datePublished: post.date,
    image: `${SITE_URL}/nodm/share.png`,
    mainEntityOfPage: `${SITE_URL}/blog/${post.slug}`,
    author: { '@type': 'Organization', name: 'Influnet', url: SITE_URL },
    publisher: { '@type': 'Organization', name: 'Influnet', url: SITE_URL },
  }).replace(/</g, '\\u003c');

  return (
    <ReadingShell>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd }} />
      <article className="mx-auto max-w-[720px] px-4 pb-24 pt-10 sm:px-8 sm:pt-16">
        <Link href="/blog" className="inline-flex items-center gap-2 text-[15px] font-semibold text-ink-soft hover:text-ink">
          <ArrowLeft className="size-4" aria-hidden /> All articles
        </Link>
        <h1 className="mt-6 font-display text-[40px] font-bold leading-[1.03] tracking-[-0.035em] sm:text-[56px]">{post.title}</h1>
        <p className="mt-5 text-[15px] text-ink-soft">
          <time dateTime={post.date}>{postDate(post.date)}</time>, {post.minutes} min read
        </p>
        <div className="mt-8 text-lg leading-[1.7]">
          {post.body.map((b, i) => (
            <Part key={i} block={b} />
          ))}
        </div>

        <aside className="mt-16 rounded-[28px] bg-brand p-7 text-night sm:p-9">
          <h2 className="font-display text-[clamp(30px,8.6vw,48px)] font-extrabold leading-none tracking-[-0.04em]">#NoDMOnlyInflunet</h2>
          <p className="mt-4 text-lg font-medium leading-relaxed">Get your free link, then grab the captions and images to tell brands about it.</p>
          <div className="mt-6 flex flex-wrap gap-3">
            <a href={SIGNUP_URL.creator} className="flex h-12 items-center rounded-full bg-night px-6 font-semibold text-white transition-colors hover:bg-white hover:text-night">Get your free link</a>
            <Link href="/nodm#post" className="flex h-12 items-center rounded-full border-[1.5px] border-night px-6 font-semibold transition-colors hover:bg-night hover:text-white">Get the captions</Link>
          </div>
        </aside>

        <h2 className="mt-16 font-display text-2xl font-bold tracking-[-0.02em]">Read next</h2>
        <ul className="mt-4 border-t border-line">
          {POSTS.filter((p) => p.slug !== post.slug).map((p) => (
            <li key={p.slug} className="border-b border-line">
              <Link href={`/blog/${p.slug}`} className="block py-5 text-lg font-semibold hover:underline">{p.title}</Link>
            </li>
          ))}
        </ul>
      </article>
    </ReadingShell>
  );
}
