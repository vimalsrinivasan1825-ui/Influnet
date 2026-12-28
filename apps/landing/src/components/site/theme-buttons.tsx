'use client';

import { useSyncExternalStore } from 'react';
import { Moon, Sun } from 'lucide-react';
import { onThemeChange, readTheme, setTheme, type Theme } from '@/lib/theme';

const OPTIONS: { id: Theme; label: string; Icon: typeof Sun }[] = [
  { id: 'light', label: 'Light theme', Icon: Sun },
  { id: 'dark', label: 'Dark theme', Icon: Moon },
];

export default function ThemeButtons() {
  const theme = useSyncExternalStore<Theme>(onThemeChange, readTheme, () => 'light');
  return (
    <div className="flex rounded-full border border-line-strong p-0.5" role="group" aria-label="Theme">
      {OPTIONS.map(({ id, label, Icon }) => (
        <button
          key={id}
          type="button"
          aria-label={label}
          title={label}
          aria-pressed={theme === id}
          onClick={() => setTheme(id)}
          className={`flex size-9 items-center justify-center rounded-full transition-colors ${
            theme === id ? 'bg-ink text-paper' : 'text-ink-soft hover:text-ink'
          }`}
        >
          <Icon className="size-4" aria-hidden />
        </button>
      ))}
    </div>
  );
}
