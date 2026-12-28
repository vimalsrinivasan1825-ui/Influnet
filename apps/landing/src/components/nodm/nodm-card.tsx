'use client';

import { useEffect, useRef } from 'react';
import Link from 'next/link';
import { ArrowRight, X } from 'lucide-react';
import { trackGA } from '@/components/analytics/google-analytics';
import { onGateReady } from '@/components/motion/use-gate-ready';
import { HASHTAG } from '@/lib/campaign';
import type { Role } from '@/lib/role';
import HashtagSearch from './hashtag-search';

const SEEN_KEY = 'influnet.nodm-card.seen';
// Lets the intro finish opening onto the page first.
const DELAY_MS = 1100;

const COPY: Record<Role, { title: string; body: string }> = {
  creator: {
    title: 'Your DMs are for friends. Collabs go to Influnet.',
    body: 'Put your Influnet link in your bio and post the hashtag. Brands then send you a proper request with their name, brief and budget, not just “hi”.',
  },
  business: {
    title: 'Creators are taking collabs out of their DMs.',
    body: 'When a creator uses this hashtag, send your request on Influnet. Your name, brief and budget reach them without getting lost in an inbox.',
  },
};

// The campaign card that opens with the site: once per visit, after the logo
// intro. A native modal dialog, so Escape, focus and the page behind are handled.
export default function NoDmCard({ role }: { role: Role }) {
  const ref = useRef<HTMLDialogElement>(null);
  const c = COPY[role];

  useEffect(() => {
    // Someone following a link to a section came for that section.
    if (window.location.hash) return;
    try {
      if (sessionStorage.getItem(SEEN_KEY)) return;
    } catch {
      // Blocked storage: show it, it just won't be remembered.
    }
    let timer = 0;
    const stop = onGateReady(() => {
      timer = window.setTimeout(() => {
        const card = ref.current;
        if (!card || card.open) return;
        card.showModal();
        document.documentElement.style.overflow = 'hidden';
        try {
          sessionStorage.setItem(SEEN_KEY, '1');
        } catch {}
        trackGA('nodm_card_view', { role });
      }, DELAY_MS);
    });
    return () => {
      stop();
      window.clearTimeout(timer);
      document.documentElement.style.overflow = '';
    };
  }, [role]);

  const close = () => ref.current?.close();

  return (
    <dialog
      ref={ref}
      aria-labelledby="nodm-card-tag"
      data-lenis-prevent
      onClose={() => {
        document.documentElement.style.overflow = '';
      }}
      // A click on the dialog itself, not its contents, is a click on the backdrop.
      onClick={(e) => e.target === e.currentTarget && close()}
      className="nodm-card m-auto max-h-[calc(100dvh-24px)] w-[calc(100%-24px)] max-w-[480px] overflow-y-auto overscroll-contain rounded-[28px] bg-card p-0 text-ink shadow-[0_40px_100px_-30px_rgba(20,17,24,.7)]"
    >
      <div className="relative bg-brand px-6 pb-7 pt-16 sm:px-8 sm:pb-8 sm:pt-20">
        <button
          type="button"
          onClick={close}
          aria-label="Close"
          className="absolute right-4 top-4 flex size-11 items-center justify-center rounded-full bg-night text-white transition-colors hover:bg-white hover:text-night"
        >
          <X className="size-5" aria-hidden />
        </button>
        <h2 id="nodm-card-tag" aria-label={HASHTAG} className="font-display font-extrabold leading-[0.92] tracking-[-0.05em] text-white">
          <span className="block text-[clamp(64px,21vw,104px)]">#NoDM</span>
          <span className="block text-[clamp(42px,13.6vw,67px)]">OnlyInflunet</span>
        </h2>
      </div>
      <div className="px-6 pb-6 pt-6 sm:px-8 sm:pb-8">
        <p className="font-display text-[22px] font-bold leading-tight tracking-[-0.02em]">{c.title}</p>
        <p className="mt-2.5 text-[16px] leading-relaxed text-ink-soft">{c.body}</p>
        <Link
          href="/nodm"
          onClick={() => trackGA('nodm_card_open', { role })}
          className="mt-5 flex h-13 items-center justify-center gap-2 rounded-full bg-ink px-6 text-[16px] font-semibold text-white transition-colors hover:bg-ink-soft"
        >
          See how it works
          <ArrowRight className="size-5" aria-hidden />
        </Link>
        <p className="mb-2.5 mt-6 text-[15px] font-semibold">See who’s posting it</p>
        <HashtagSearch from="card" />
      </div>
    </dialog>
  );
}
