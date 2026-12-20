'use client';

import dynamic from 'next/dynamic';
import { Component, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useStore } from 'zustand';
import { coreStore } from '@/store/coreStore';
import { usePreferencesStore } from '@/store/preferencesStore';
import { useReducedMotion } from '@/hooks/useReducedMotion';
import { sculptureProfile } from '@/lib/graphics/quality';
import { cn } from '@/lib/utils/cn';
import { chooseSculptureRenderMode, detectWebGL } from '@/components/core/webgl';
import { SculptureFallback } from './SculptureFallback';

// Three.js + R3F are only downloaded when WebGL will actually be used.
const SculptureScene = dynamic(() => import('./SculptureScene'), { ssr: false, loading: () => null });

class SceneBoundary extends Component<{ onError: () => void; children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override componentDidCatch(error: unknown) {
    console.warn('[voidspace] Sculpture disabled, using the SVG fallback:', error);
    this.props.onError();
  }
  override render() {
    return this.state.failed ? null : this.props.children;
  }
}

const subscribeNoop = () => () => {};
let webglProbe: boolean | null = null;

/** WebGL availability, probed once per page load on the client (false during SSR). */
function useWebGLAvailable(): boolean {
  return useSyncExternalStore(
    subscribeNoop,
    () => {
      if (webglProbe === null) webglProbe = detectWebGL();
      return webglProbe;
    },
    () => false,
  );
}

function markWebglFailed() {
  coreStore.setState({ webglFailed: true, webglReady: false });
}

export function useSculptureRenderMode() {
  const webglAvailable = useWebGLAvailable();
  const reducedMotion = useReducedMotion();
  const quality = usePreferencesStore((s) => s.prefs.graphicsQuality);
  const prefsLoaded = usePreferencesStore((s) => s.loaded);
  const webglFailed = useStore(coreStore, (s) => s.webglFailed);
  const mode = chooseSculptureRenderMode({ webglAvailable, reducedMotion, quality, webglFailed });
  // Wait for stored preferences so a user who chose "Reduced" never gets an animated scene first.
  return { mode: prefsLoaded ? mode : 'fallback', quality, reducedMotion } as const;
}

/**
 * The home hero sculpture. The SVG rendition is server-rendered for an instant
 * first paint and stays as the fallback; the WebGL scene fades in over it once
 * it has drawn a frame. Text input on the page never waits for any of this.
 */
export function Sculpture({ className }: { className?: string }) {
  const [container, setContainer] = useState<HTMLDivElement | null>(null);
  const webglReady = useStore(coreStore, (s) => s.webglReady);
  const { mode, quality, reducedMotion } = useSculptureRenderMode();
  const profile = useMemo(
    () => sculptureProfile(quality, reducedMotion, typeof window !== 'undefined' ? window.devicePixelRatio : 1),
    [quality, reducedMotion],
  );
  const usesWebgl = mode !== 'fallback';
  const showFallback = !usesWebgl || !webglReady;

  return (
    <div
      ref={setContainer}
      className={cn(className ?? 'relative')}
      data-testid="core-anchor"
      data-render-mode={mode}
      data-quality={profile.tier}
      data-webgl-ready={usesWebgl && webglReady ? 'true' : 'false'}
    >
      <div className={cn('absolute inset-0 transition-opacity duration-1000', showFallback ? 'opacity-100' : 'pointer-events-none opacity-0')}>
        <SculptureFallback animate={showFallback && !reducedMotion} />
      </div>
      {usesWebgl && container && (
        <SceneBoundary onError={markWebglFailed}>
          <SculptureScene profile={profile} container={container} onFailure={markWebglFailed} />
        </SceneBoundary>
      )}
    </div>
  );
}
