'use client';

import { useState } from 'react';
import { Check, Copy } from 'lucide-react';

export default function CopyQuote({ text }: { text: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setState('copied');
    } catch {
      setState('failed');
    }
    setTimeout(() => setState('idle'), 2000);
  }
  return (
    <div className="my-7 rounded-3xl rounded-bl-lg bg-magenta-tint p-6">
      <p className="whitespace-pre-line text-lg leading-relaxed text-ink">{text}</p>
      <button
        type="button"
        onClick={copy}
        className="mt-4 flex h-11 items-center gap-2 rounded-full bg-ink px-5 text-[15px] font-semibold text-paper transition-colors hover:bg-ink-soft"
      >
        {state === 'copied' ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />}
        <span aria-live="polite">{state === 'copied' ? 'Copied' : state === 'failed' ? 'Press and hold to copy' : 'Copy'}</span>
      </button>
    </div>
  );
}
