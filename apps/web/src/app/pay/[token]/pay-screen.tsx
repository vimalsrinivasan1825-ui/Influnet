'use client';

import { useEffect, useState, type CSSProperties } from 'react';
import Image from 'next/image';
import { Moon, Sun } from 'lucide-react';
import { ProPayCard } from '@/components/pay/pro-pay-card';

const THEME_KEY = 'influnet:pay-theme';
// The app's tokens have no dark set, so this page brings its own.
const DARK = {
  '--surface': '#101114', '--surface-card': '#191b20', '--surface-muted': '#23262d',
  '--border': '#2b2e36', '--hairline': '#2b2e36', '--hairline-strong': '#3d414b',
  '--content': '#f4f5f7', '--content-soft': '#bcc1cc', '--content-muted': '#949aa7',
  '--ok': '#6fd6a3', '--ok-soft': '#173026', '--danger': '#ff9d95', '--danger-soft': '#3a1d1b',
  colorScheme: 'dark',
} as CSSProperties;

export function PayScreen({ payPath }: { payPath: string }) {
  const [dark, setDark] = useState(false);
  useEffect(() => {
    try { setDark(localStorage.getItem(THEME_KEY) === 'dark'); } catch { /* private mode */ }
  }, []);
  const choose = (next: boolean) => {
    setDark(next);
    try { localStorage.setItem(THEME_KEY, next ? 'dark' : 'light'); } catch { /* private mode */ }
  };

  return (
    <div className="theme-brand min-h-dvh bg-surface text-content" style={dark ? DARK : undefined}>
      <div className="mx-auto flex w-full max-w-md flex-col gap-5 px-4 pb-10 pt-5">
        <header className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Image src="/influet_logo.png" alt="" width={28} height={28} className="size-7 object-contain" />
            <span className="text-lg font-semibold tracking-tight">influnet</span>
          </div>
          <div className="flex rounded-full border border-hairline bg-surface-card p-1" role="group" aria-label="Theme">
            {([[false, Sun, 'Light'], [true, Moon, 'Dark']] as const).map(([value, Icon, label]) => (
              <button key={label} type="button" aria-label={label} aria-pressed={dark === value} onClick={() => choose(value)}
                className={`flex size-8 items-center justify-center rounded-full ${dark === value ? 'bg-surface-muted text-content' : 'text-content-muted'}`}>
                <Icon className="size-4" />
              </button>
            ))}
          </div>
        </header>
        <main className="rounded-3xl border border-hairline bg-surface-card p-5 shadow-[var(--shadow-card)] sm:p-6">
          <h1 className="sr-only">Pay for Influnet Pro</h1>
          <ProPayCard payPath={payPath} />
        </main>
      </div>
    </div>
  );
}
