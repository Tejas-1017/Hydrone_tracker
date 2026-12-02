'use client';

import { useEffect, useState } from 'react';
import { Moon, Sun } from 'lucide-react';
import { useTheme } from 'next-themes';
import { cn } from '@/lib/utils';

const OPTIONS = [
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
];

/** A small two-way switch. It is the same everywhere in the app. */
export function ThemeToggle({ className }) {
  const { theme, setTheme } = useTheme();
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const index = theme === 'light' ? 0 : 1;

  return (
    <div
      role="radiogroup"
      aria-label="Colour theme"
      className={cn(
        'relative inline-grid h-9 grid-cols-2 rounded-full border border-edge bg-surface-2 p-0.5',
        className,
      )}
    >
      {ready && (
        <span
          aria-hidden="true"
          className="absolute inset-y-0.5 left-0.5 w-[calc(50%-2px)] rounded-full bg-ocean-cyan transition-transform duration-300 ease-out"
          style={{ transform: `translateX(${index * 100}%)` }}
        />
      )}
      {OPTIONS.map(({ value, label, icon: Icon }) => {
        const active = ready && theme === value;
        return (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={`${label} mode`}
            title={`${label} mode`}
            onClick={() => setTheme(value)}
            className={cn(
              'relative z-10 grid w-10 place-items-center rounded-full transition-colors',
              active ? 'text-[#04121c]' : 'text-brand-6/70 hover:text-foreground',
            )}
          >
            <Icon className="size-4" />
          </button>
        );
      })}
    </div>
  );
}
