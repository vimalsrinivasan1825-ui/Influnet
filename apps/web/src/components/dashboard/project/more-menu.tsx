'use client';

/** Three dots that open a short list. Escape, a click outside or a choice closes it. */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { EllipsisVertical } from 'lucide-react';
import { cn } from '@/lib/utils';

export function MoreMenu({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); button.current?.focus(); } };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape); };
  }, [open]);
  return (
    <div ref={box} className="relative shrink-0">
      <button ref={button} type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label="More options" className="grid size-11 place-items-center rounded-full bg-surface-subtle text-content hover:bg-hairline"><EllipsisVertical className="size-5" /></button>
      {open && (
        <div onClick={() => setOpen(false)} className="absolute right-0 top-12 z-30 w-72 max-w-[calc(100vw-2rem)] rounded-3xl border border-hairline bg-surface-card p-2 text-content shadow-[var(--shadow-pop)]">
          {children}
        </div>
      )}
    </div>
  );
}

export function MenuItem({ href, onClick, note, danger, children }: { href?: string; onClick?: () => void; note?: string; danger?: boolean; children: ReactNode }) {
  const look = cn('flex min-h-12 w-full flex-col items-start justify-center rounded-2xl px-4 py-2 text-left text-base font-bold! hover:bg-surface-muted', danger && 'text-danger');
  const inner = <><span>{children}</span>{note && <span className="text-sm font-medium! text-content-muted">{note}</span>}</>;
  return href ? <Link href={href} className={look}>{inner}</Link> : <button type="button" onClick={onClick} className={look}>{inner}</button>;
}
