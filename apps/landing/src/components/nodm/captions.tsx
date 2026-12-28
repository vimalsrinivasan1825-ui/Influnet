'use client';

import { useState } from 'react';
import { Check, Copy, Download } from 'lucide-react';
import { trackGA } from '@/components/analytics/google-analytics';

type Caption = { id: string; label: string; text: (link: string) => string };

const CAPTIONS: Caption[] = [
  { id: 'bio', label: 'For your bio', text: (l) => `#NoDM, only Influnet\n${l}` },
  {
    id: 'story',
    label: 'For a story',
    text: (l) => `Brands, my DMs are for friends. Collabs go here: ${l}\n#NoDM only Influnet`,
  },
  {
    id: 'reply',
    label: 'When a brand DMs you',
    text: (l) =>
      `Hi! Thanks for reaching out. I take all my collabs on Influnet so nothing gets lost. Please send me a request here with what you need and your budget: ${l}`,
  },
  {
    id: 'post',
    label: 'For a reel or post',
    text: (l) =>
      `How many paid collabs have I lost in my DMs? No idea, and that's the problem.\n\nSo from today: #NoDM, only Influnet. If you're a brand, send me a request with your name, your brief and your budget. I'll see it.\n\n${l}\n\n#NoDM #Influnet`,
  },
];

const IMAGES = [
  { src: '/nodm/story.png', w: 1080, h: 1920, label: 'Story image', file: 'nodm-only-influnet-story.png' },
  { src: '/nodm/post.png', w: 1080, h: 1350, label: 'Post image', file: 'nodm-only-influnet-post.png' },
];

export default function Captions() {
  const [name, setName] = useState('');
  const [copied, setCopied] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const link = `influnet.io/${name || 'yourname'}`;

  async function copy(c: Caption) {
    try {
      await navigator.clipboard.writeText(c.text(link));
      setFailed(false);
      setCopied(c.id);
      setTimeout(() => setCopied((now) => (now === c.id ? null : now)), 2000);
      trackGA('nodm_copy', { caption: c.id });
    } catch {
      setFailed(true);
    }
  }

  return (
    <div className="grid gap-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,440px)] lg:gap-16">
      <div>
        <label htmlFor="nodm-name" className="text-[15px] font-semibold">
          Your Influnet username
        </label>
        <div className="mt-2 flex h-14 max-w-[460px] items-center rounded-2xl border border-line-strong bg-card px-4 text-lg focus-within:border-brand">
          <span className="text-ink-soft">influnet.io/</span>
          <input
            id="nodm-name"
            value={name}
            onChange={(e) => setName(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 30))}
            placeholder="yourname"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            className="min-w-0 flex-1 bg-transparent font-semibold outline-none placeholder:font-normal placeholder:text-muted"
          />
        </div>
        <p className="mt-2 text-[15px] text-ink-soft">Type it once and your link is filled in below.</p>

        <ul className="mt-8 border-t border-line">
          {CAPTIONS.map((c) => (
            <li key={c.id} className="flex flex-col gap-4 border-b border-line py-6 sm:flex-row sm:items-start sm:justify-between sm:gap-8">
              <div className="min-w-0">
                <h3 className="text-[15px] font-semibold text-ink-soft">{c.label}</h3>
                <p className="mt-1.5 whitespace-pre-line text-lg leading-relaxed [overflow-wrap:anywhere]">{c.text(link)}</p>
              </div>
              <button
                type="button"
                onClick={() => copy(c)}
                aria-label={`Copy: ${c.label}`}
                className="flex h-11 w-[108px] shrink-0 items-center justify-center gap-2 rounded-full border border-line-strong text-[15px] font-semibold transition-colors hover:bg-paper-deep"
              >
                {copied === c.id ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />}
                {copied === c.id ? 'Copied' : 'Copy'}
              </button>
            </li>
          ))}
        </ul>
        <p role="status" className="mt-3 text-[15px] text-ink-soft">
          {failed ? 'Your browser blocked copying. Press and hold the text to copy it.' : ''}
        </p>
      </div>

      <div className="grid grid-cols-2 items-end gap-4 self-start">
        {IMAGES.map((im) => (
          <a
            key={im.src}
            href={im.src}
            download={im.file}
            onClick={() => trackGA('nodm_download', { image: im.label })}
            className="group block"
          >
            {/* A plain img: the file itself is what gets downloaded. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={im.src} width={im.w} height={im.h} alt={`${im.label}: #NoDM. Only Influnet.`} loading="lazy" className="h-auto w-full rounded-2xl" />
            <span className="mt-3 flex items-center gap-2 text-[15px] font-semibold group-hover:underline">
              <Download className="size-4 shrink-0" aria-hidden />
              {im.label}
            </span>
          </a>
        ))}
      </div>
    </div>
  );
}
