import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import ReadingShell from '@/components/site/reading-shell';
import StoreBadges from '@/components/site/store-badges';
import BioCard from '@/components/nodm/bio-card';
import Captions from '@/components/nodm/captions';
import HashtagSearch from '@/components/nodm/hashtag-search';
import { SIGNUP_URL } from '@/components/site/links';
import { POSTS } from '@/lib/blog-data';
import { HASHTAG } from '@/lib/campaign';

const TITLE = '#NoDMOnlyInflunet: take brand collabs out of your DMs';
const DESCRIPTION =
  'Put one link in your bio and let brands send you a proper request with their name, brief and budget. Get the #NoDMOnlyInflunet captions and images.';

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: '/nodm' },
  openGraph: { title: '#NoDMOnlyInflunet', description: DESCRIPTION, type: 'website', url: '/nodm', images: ['/nodm/share.png'] },
  twitter: { card: 'summary_large_image', title: '#NoDMOnlyInflunet', description: DESCRIPTION, images: ['/nodm/share.png'] },
};

const STEPS = [
  { t: 'Make your profile', b: 'Create a free Influnet profile and connect your socials. You get one link: influnet.io/yourname.' },
  { t: 'Change your bio', b: 'Take out "DM for collabs" and add your Influnet link. The same link proves the account is yours, without sharing a password.' },
  { t: 'Post it with #NoDMOnlyInflunet', b: 'Tell brands once, in a story or a reel. After that, send every collab DM to your link.' },
];

const DIFFERENCE = [
  ['"Hi, collab?" from someone you don\'t know', 'A request with the business name and what it wants'],
  ['No way to tell a real brand from a fake one', 'Businesses reviewed by our team, or clearly marked unverified'],
  ['Terms spread over chats, calls and voice notes', 'Amount and terms agreed in writing by both sides'],
  ['Shooting first and hoping to be paid', 'A project that waits until the advance is confirmed'],
];

// Checked against the product, like lib/faq-data.ts.
const QUESTIONS = [
  { q: 'Does #NoDMOnlyInflunet switch off my DMs?', a: 'No. Your Instagram stays exactly as it is, and friends and followers can still message you. #NoDMOnlyInflunet only tells brands where to send paid work.' },
  { q: 'Is it free for creators?', a: 'Yes. Creating your profile and sharing your link is free.' },
  { q: 'What if a brand still sends me a DM?', a: 'Send the ready reply from this page with your link. The brand can then send you a request with all the details.' },
  { q: 'I run a brand. Can I use #NoDMOnlyInflunet?', a: 'Yes. Post an open campaign and ask creators to apply on Influnet, so every applicant comes with a profile and past work.' },
];

const h2 = 'font-display text-4xl font-bold leading-[1.02] tracking-[-0.035em] sm:text-5xl';
const wrap = 'mx-auto max-w-[1240px] px-4 sm:px-8';

export default function NoDmPage() {
  return (
    <ReadingShell>
      <section className={`${wrap} grid items-center gap-6 py-12 sm:py-16 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:gap-14`}>
        <div>
          <h1 aria-label={HASHTAG} className="font-display font-extrabold leading-[0.9] tracking-[-0.05em] text-brand">
            <span className="block text-[clamp(76px,13vw,168px)]">#NoDM</span>
            <span className="block text-[clamp(49px,8.4vw,108px)]">OnlyInflunet</span>
          </h1>
          <p className="mt-7 max-w-[520px] text-lg leading-relaxed text-ink-soft sm:text-xl">
            Paid collabs get lost between &quot;hi&quot; and spam. Give brands one link instead, and get a proper request
            with their name, their brief and their budget.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <a href={SIGNUP_URL.creator} className="flex h-14 items-center rounded-full bg-ink px-7 text-[17px] font-semibold text-paper transition-colors hover:bg-ink-soft">
              Get your free link
            </a>
            <a href="#post" className="flex h-14 items-center rounded-full border-[1.5px] border-line-strong px-7 text-[17px] font-semibold transition-colors hover:bg-paper-deep">
              Get the captions
            </a>
          </div>
          <div className="mt-8 max-w-[400px]">
            <p className="mb-2.5 text-[15px] font-semibold">See who’s posting it</p>
            <HashtagSearch from="page" />
          </div>
        </div>
        <BioCard />
      </section>

      <section className="bg-paper-deep py-20 sm:py-28">
        <div className={wrap}>
          <h2 className={h2}>Join in three steps</h2>
          <ol className="mt-12 grid gap-10 md:grid-cols-3 md:gap-8">
            {STEPS.map((s, i) => (
              <li key={s.t}>
                <span className="font-display text-6xl font-extrabold leading-none tracking-[-0.04em] text-brand">{i + 1}</span>
                <h3 className="mt-4 font-display text-2xl font-bold tracking-[-0.02em]">{s.t}</h3>
                <p className="mt-2 max-w-[360px] text-[17px] leading-relaxed text-ink-soft">{s.b}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section id="post" className="scroll-mt-16 py-20 sm:py-28">
        <div className={wrap}>
          <h2 className={h2}>Copy, paste, post</h2>
          <p className="mb-10 mt-4 max-w-[560px] text-lg leading-relaxed text-ink-soft">
            Use these as they are or change them to sound like you. Just keep #NoDMOnlyInflunet as one word.
          </p>
          <Captions />
        </div>
      </section>

      <section className="bg-paper-deep py-20 sm:py-28">
        <div className={wrap}>
          <h2 className={`${h2} max-w-[720px]`}>What changes when it isn&apos;t a DM</h2>
          <div className="mt-12 hidden grid-cols-2 gap-10 pb-4 text-[17px] font-semibold sm:grid">
            <span className="text-ink-soft">In your DMs</span>
            <span className="text-brand-deep">On Influnet</span>
          </div>
          <ul className="mt-8 border-t border-line-strong sm:mt-0">
            {DIFFERENCE.map(([dm, inf]) => (
              <li key={dm} className="grid gap-2 border-b border-line-strong py-6 text-lg leading-snug sm:grid-cols-2 sm:gap-10">
                <span className="text-ink-soft"><span className="sr-only">In your DMs: </span>{dm}</span>
                <span className="font-semibold"><span className="sr-only">On Influnet: </span>{inf}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="py-20 sm:py-28">
        <div className={`${wrap} grid gap-16 lg:grid-cols-2 lg:gap-20`}>
          <div>
            <h2 className={h2}>Good to know</h2>
            <div className="mt-8 border-t border-line">
              {QUESTIONS.map((f) => (
                <details key={f.q} className="group border-b border-line">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-6 py-5 text-lg font-semibold [&::-webkit-details-marker]:hidden">
                    {f.q}
                    <span aria-hidden className="text-2xl font-normal leading-none text-ink-soft transition-transform group-open:rotate-45">+</span>
                  </summary>
                  <p className="pb-6 text-[17px] leading-relaxed text-ink-soft">{f.a}</p>
                </details>
              ))}
            </div>
          </div>
          <div>
            <h2 className={h2}>Read more</h2>
            <ul className="mt-8 border-t border-line">
              {POSTS.map((p) => (
                <li key={p.slug} className="border-b border-line">
                  <Link href={`/blog/${p.slug}`} className="group flex items-center justify-between gap-6 py-5 text-lg font-semibold">
                    <span className="group-hover:underline">{p.title}</span>
                    <ArrowRight className="size-5 shrink-0 text-ink-soft" aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      <section className="bg-brand text-night">
        <div className={`${wrap} flex flex-col gap-8 py-20 sm:py-24 lg:flex-row lg:items-end lg:justify-between`}>
          <h2 className="max-w-[720px] font-display text-[44px] font-extrabold leading-[0.98] tracking-[-0.04em] sm:text-7xl">
            Your next collab deserves better than &quot;hi&quot;.
          </h2>
          <div className="flex flex-col items-start gap-4">
            <a href={SIGNUP_URL.creator} className="flex h-14 items-center rounded-full bg-night px-7 text-[17px] font-semibold text-white transition-colors hover:bg-white hover:text-night">
              Get your free link
            </a>
            <StoreBadges size="sm" />
          </div>
        </div>
      </section>
    </ReadingShell>
  );
}
