'use client';

import React, { useEffect, useState } from 'react';
import { Moon, Sun } from 'lucide-react';

const THEME_STORAGE_KEY = 'twiggy_theme';

export function ThemeToggle() {
  const [theme, setTheme] = useState<'light' | 'dark'>('light');

  useEffect(() => {
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      const next = saved === 'dark' ? 'dark' : 'light';
      setTheme(next);
      document.documentElement.dataset.theme = next;
    } catch {
      // ignore storage errors
    }
  }, []);

  function applyTheme(next: 'light' | 'dark') {
    setTheme(next);
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // ignore
    }
  }

  return (
    <div
      className="inline-flex items-center rounded-full p-0.5 border border-[var(--tg-border)] bg-[var(--tg-surface-subtle)]"
      role="group"
      aria-label="Theme mode"
    >
      <button
        type="button"
        onClick={() => applyTheme('light')}
        aria-label="Switch to Aura Light Editorial theme"
        title="Aura Light Editorial theme"
        className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-[11px] font-semibold transition-all cursor-pointer ${
          theme === 'light'
            ? 'bg-[var(--tg-surface)] text-[var(--tg-text)] shadow-xs'
            : 'text-[var(--tg-text-muted)] hover:text-[var(--tg-text)]'
        }`}
      >
        <Sun className="w-3 h-3 text-[#EA580C]" />
        <span className="hidden sm:inline">Light</span>
      </button>
      <button
        type="button"
        onClick={() => applyTheme('dark')}
        aria-label="Switch to Aura Dark Glass theme"
        title="Aura Dark Glass theme"
        className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-[11px] font-semibold transition-all cursor-pointer ${
          theme === 'dark'
            ? 'bg-[#191C21] text-white shadow-xs border border-white/10'
            : 'text-[var(--tg-text-muted)] hover:text-[var(--tg-text)]'
        }`}
      >
        <Moon className="w-3 h-3 text-[#FB923C]" />
        <span className="hidden sm:inline">Dark</span>
      </button>
    </div>
  );
}
