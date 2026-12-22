'use client';

import { Settings } from 'lucide-react';
import type { AppMode } from '@/types';
import { useAppStore } from '@/store/appStore';
import { cn } from '@/lib/utils/cn';
import { MODES, NAV_MODES } from './modes';

/** Original orbital mark: a planet, a tilted ring that passes behind it, and a moon. */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true" fill="none">
      <path d="M5.2 21.6c-2.4-3 3.4-9.1 12.9-13.5 5.8-2.7 10.4-3.4 11.6-1.9" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" opacity="0.55" />
      <circle cx="16" cy="16" r="6.4" stroke="currentColor" strokeWidth="1.5" />
      <path d="M29.7 6.2c1.4 1.8-3.2 6.6-10.6 10.8-7.7 4.4-13.6 6.3-13.9 4.6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      <circle cx="26.4" cy="24.6" r="1.5" fill="currentColor" />
    </svg>
  );
}

/**
 * Slim persistent navigation. One set of links: inline in the top bar on
 * larger screens, and a fixed bottom tab bar (with safe-area padding) on phones.
 */
export function Header({ onNavigate }: { onNavigate: (mode: AppMode) => void }) {
  const mode = useAppStore((s) => s.mode);
  const openSettings = useAppStore((s) => s.openSettings);

  return (
    <header className="relative z-30 shrink-0 border-b border-line/70 pt-[env(safe-area-inset-top)]">
      <div className="mx-auto flex h-14 max-w-[110rem] items-center justify-between gap-4 px-4 sm:h-16 sm:px-8 lg:px-10">
        <a
          href="#home"
          onClick={(e) => {
            e.preventDefault();
            onNavigate('home');
          }}
          className="flex items-center gap-3 rounded-md text-ink"
          aria-label="VOIDSPACE home"
        >
          <BrandMark className="size-7 text-lavender" />
          <span className="text-[0.8125rem] font-medium tracking-[0.42em] text-ink">VOIDSPACE</span>
        </a>

        <nav
          aria-label="Primary"
          className={cn(
            'max-md:fixed max-md:inset-x-0 max-md:bottom-0 max-md:z-40 max-md:border-t max-md:border-line/80 max-md:bg-[#060a16]/92 max-md:backdrop-blur-xl',
            'max-md:pb-[env(safe-area-inset-bottom)]',
          )}
        >
          <ul className="flex items-stretch max-md:justify-around md:gap-2 lg:gap-6">
            {NAV_MODES.map((id) => {
              const m = MODES[id];
              const Icon = m.icon;
              const active = mode === id;
              return (
                <li key={id} className="max-md:flex-1">
                  <a
                    href={`#${id}`}
                    onClick={(e) => {
                      e.preventDefault();
                      onNavigate(id);
                    }}
                    aria-current={active ? 'page' : undefined}
                    aria-keyshortcuts={m.shortcut}
                    data-testid={`nav-${id}`}
                    className={cn(
                      'group relative flex items-center justify-center rounded-md transition-colors duration-200',
                      'max-md:h-16 max-md:flex-col max-md:gap-1 max-md:text-[0.6875rem]',
                      'md:h-16 md:px-3 md:text-[0.9rem]',
                      active ? 'text-ink' : 'text-ink-muted hover:text-ink',
                    )}
                  >
                    <Icon size={20} strokeWidth={1.6} className={cn('md:hidden', active && 'text-lavender')} aria-hidden="true" />
                    <span>{m.label}</span>
                    <span
                      aria-hidden="true"
                      className={cn(
                        'absolute rounded-full bg-lavender transition-opacity duration-300',
                        'max-md:top-0 max-md:h-0.5 max-md:w-8',
                        'md:-bottom-px md:inset-x-3 md:h-[2px]',
                        active ? 'opacity-100 shadow-[0_0_12px_rgb(185_162_255/0.9)]' : 'opacity-0',
                      )}
                    />
                  </a>
                </li>
              );
            })}
          </ul>
        </nav>

        <button
          type="button"
          className="vs-icon-btn -mr-2"
          aria-label="Settings"
          title="Settings"
          onClick={(e) => {
            e.currentTarget.focus(); // Safari does not focus clicked buttons; the dialog returns focus here.
            openSettings();
          }}
        >
          <Settings size={20} strokeWidth={1.6} aria-hidden="true" />
        </button>
      </div>
    </header>
  );
}
