'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { liveQuery } from 'dexie';
import { LazyMotion, MotionConfig } from 'motion/react';
import * as m from 'motion/react-m';
import { preferencesRepository } from '@/lib/storage/preferencesRepository';
import type { AppMode } from '@/types';
import { useAppStore } from '@/store/appStore';
import { coreStore } from '@/store/coreStore';
import { usePreferencesStore } from '@/store/preferencesStore';
import { useReducedMotion } from '@/hooks/useReducedMotion';
import { getDb } from '@/lib/storage/db';
import { toStorageError } from '@/lib/storage/errors';
import { cn } from '@/lib/utils/cn';
import { Toasts } from '@/components/ui/Toasts';
import { HomePanel } from '@/features/home/HomePanel';
import { FocusPanel } from '@/features/focus/FocusPanel';
import { useFocusRuntime } from '@/features/focus/focusInstance';
import { Header } from './Header';
import { MODES, SHORTCUTS, hashForMode, modeFromHash } from './modes';

function PanelLoading() {
  return (
    <p className="px-6 py-16 text-center text-sm text-ink-muted" role="status">
      Loading…
    </p>
  );
}

// Not needed for first paint: loaded on demand.
const GalaxyPanel = dynamic(() => import('@/features/galaxy/GalaxyPanel').then((mod) => mod.GalaxyPanel), {
  ssr: false,
  loading: PanelLoading,
});
const InsightsPanel = dynamic(() => import('@/features/insights/InsightsPanel').then((mod) => mod.InsightsPanel), {
  ssr: false,
  loading: PanelLoading,
});
const ExplorePanel = dynamic(() => import('@/features/explore/ExplorePanel').then((mod) => mod.ExplorePanel), {
  ssr: false,
  loading: PanelLoading,
});
const SettingsDialog = dynamic(() => import('@/features/settings/SettingsDialog').then((mod) => mod.SettingsDialog), {
  ssr: false,
});

const PANEL_CHUNKS: Partial<Record<AppMode, () => Promise<unknown>>> = {
  galaxy: () => import('@/features/galaxy/GalaxyPanel'),
  insights: () => import('@/features/insights/InsightsPanel'),
  explore: () => import('@/features/explore/ExplorePanel'),
};

// The prerendered page is Home, so a deep link such as #galaxy would request
// its panel only after hydration has rendered Home and synced the hash. Start
// that download as soon as this module runs in the browser, overlapping it
// with hydration. The bundler shares the request with the dynamic() loader.
if (typeof window !== 'undefined') void PANEL_CHUNKS[modeFromHash(window.location.hash)]?.().catch(() => {});

const loadMotionFeatures = () => import('./motionFeatures').then((mod) => mod.default);

function isEditable(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable ||
    target.tagName === 'INPUT' ||
    target.tagName === 'TEXTAREA' ||
    target.tagName === 'SELECT' ||
    target.getAttribute('role') === 'application'
  );
}

function ModePanel({ mode, onNavigate }: { mode: AppMode; onNavigate: (m: AppMode) => void }) {
  switch (mode) {
    case 'home':
      return <HomePanel onNavigate={onNavigate} />;
    case 'galaxy':
      return <GalaxyPanel onNavigate={onNavigate} />;
    case 'focus':
      return <FocusPanel onNavigate={onNavigate} />;
    case 'insights':
      return <InsightsPanel onNavigate={onNavigate} />;
    case 'explore':
      return <ExplorePanel />;
  }
}

/**
 * The single-route application. One persistent shell and navigation; mode
 * panels swap in place. The mode is mirrored to the URL hash so Back/Forward
 * work; no note content ever reaches the URL.
 */
export function AppShell() {
  const mode = useAppStore((s) => s.mode);
  const setMode = useAppStore((s) => s.setMode);
  const settingsOpen = useAppStore((s) => s.settingsOpen);
  const loadPrefs = usePreferencesStore((s) => s.load);
  const modeShortcutsEnabled = usePreferencesStore((s) => s.prefs.modeShortcutsEnabled);
  const reducedMotion = useReducedMotion();
  const userNavigated = useRef(false);
  const [storageProblem, setStorageProblem] = useState<string | null>(null);

  useFocusRuntime();

  // Boot: preferences (kept in sync across tabs) + a storage availability check.
  useEffect(() => {
    void loadPrefs();
    const subscription = liveQuery(() => preferencesRepository.read()).subscribe({
      next: ({ prefs, generation }) => {
        const current = usePreferencesStore.getState();
        if (!current.loaded || current.generation !== generation || JSON.stringify(current.prefs) !== JSON.stringify(prefs)) void loadPrefs();
      },
      error: () => void loadPrefs(),
    });
    getDb()
      .open()
      .catch((e: unknown) => setStorageProblem(toStorageError(e).message));
    return () => subscription.unsubscribe();
  }, [loadPrefs]);

  const navigate = useCallback(
    (next: AppMode) => {
      userNavigated.current = true;
      setMode(next);
      const hash = hashForMode(next);
      if (window.location.hash !== hash) {
        window.history.pushState(null, '', hash || window.location.pathname + window.location.search);
      }
    },
    [setMode],
  );

  // URL hash ⇄ mode.
  useEffect(() => {
    let routeState: unknown = window.history.state;
    const sync = () => {
      // A native hash navigation can create an entry without the router's
      // history state. Every mode shares this route, so keep the existing state
      // on that entry for subsequent Back/Forward traversal.
      const currentState: unknown = window.history.state;
      if (currentState === null && routeState !== null) {
        window.history.replaceState(routeState, '');
      } else {
        routeState = currentState;
      }
      setMode(modeFromHash(window.location.hash));
    };
    sync();
    window.addEventListener('popstate', sync);
    window.addEventListener('hashchange', sync);
    return () => {
      window.removeEventListener('popstate', sync);
      window.removeEventListener('hashchange', sync);
    };
  }, [setMode]);

  // After the user changes mode, move focus to the new page heading (screen readers announce it).
  useEffect(() => {
    if (!userNavigated.current) return;
    const origin = document.activeElement;
    let frames = 0;
    let raf = 0;
    const tryFocus = () => {
      // The panel may load late: never take focus from where the user has moved it since.
      const active = document.activeElement;
      if (active && active !== origin && active !== document.body) return;
      const heading = document.querySelector<HTMLElement>('#main h1');
      if (heading) heading.focus({ preventScroll: true });
      else if (frames++ < 60) raf = requestAnimationFrame(tryFocus);
    };
    raf = requestAnimationFrame(tryFocus);
    return () => cancelAnimationFrame(raf);
  }, [mode]);

  // Global shortcuts.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || settingsOpen) return;
      if (isEditable(e.target) || document.querySelector('dialog[open]')) return;
      if (document.fullscreenElement) return;
      if (!modeShortcutsEnabled && e.key !== 'Escape') return;
      const next = e.key === 'Escape' ? 'home' : SHORTCUTS[e.key];
      if (next && next !== useAppStore.getState().mode) {
        e.preventDefault();
        navigate(next);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [navigate, settingsOpen, modeShortcutsEnabled]);

  // Pointer position for the sculpture's parallax (throttled to animation frames).
  useEffect(() => {
    let raf = 0;
    let x = 0;
    let y = 0;
    const onMove = (e: PointerEvent) => {
      x = (e.clientX / window.innerWidth) * 2 - 1;
      y = (e.clientY / window.innerHeight) * 2 - 1;
      if (!raf) {
        raf = requestAnimationFrame(() => {
          raf = 0;
          coreStore.setState({ pointer: { x, y } });
        });
      }
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    return () => {
      window.removeEventListener('pointermove', onMove);
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);

  return (
    <LazyMotion features={loadMotionFeatures} strict>
      <MotionConfig reducedMotion={reducedMotion ? 'always' : 'never'}>
        <div
          className="relative flex h-dvh flex-col overflow-hidden bg-void"
          data-reduced-motion={reducedMotion ? 'true' : 'false'}
          data-mode={mode}
        >
          <div className="vs-atmosphere" aria-hidden="true" />
          <a
            href="#main"
            onClick={(event) => {
              event.preventDefault();
              document.getElementById('main')?.focus();
            }}
            className="sr-only z-50 rounded-md bg-panel px-3 py-2 focus:not-sr-only focus:fixed focus:left-3 focus:top-3"
          >
            Skip to content
          </a>
          <Header onNavigate={navigate} />

          {storageProblem && (
            <p role="alert" className="relative z-20 mx-4 mt-3 rounded-xl border border-danger/40 bg-[#2a1220] px-4 py-2 text-sm text-[#ffd6df] sm:mx-8">
              {storageProblem}
            </p>
          )}

          <main
            id="main"
            tabIndex={-1}
            aria-label={MODES[mode].label}
            className={cn(
              'vs-scroll relative z-10 flex min-h-0 flex-1 flex-col overflow-x-hidden',
              mode === 'focus' ? 'overflow-hidden' : 'overflow-y-auto',
              'max-md:pb-[calc(4rem+env(safe-area-inset-bottom))]',
            )}
          >
            <m.div
              key={mode}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
              className="flex min-h-full flex-1 flex-col"
            >
              <ModePanel mode={mode} onNavigate={navigate} />
            </m.div>
          </main>

          {settingsOpen && <SettingsDialog />}
          <Toasts />
        </div>
      </MotionConfig>
    </LazyMotion>
  );
}
