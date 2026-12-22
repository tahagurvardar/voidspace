'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { useStore } from 'zustand';
import { ChevronDown, CloudRain, Orbit, Volume2, VolumeX, Waves, Wind } from 'lucide-react';
import { AMBIENT_CHANNELS, type AmbientChannel } from '@/types';
import { ambientEngine } from '@/lib/audio/ambientEngine';
import { usePreferencesStore } from '@/store/preferencesStore';
import { useAppStore } from '@/store/appStore';
import { cn } from '@/lib/utils/cn';

const META: Record<AmbientChannel, { label: string; icon: typeof CloudRain }> = {
  rain: { label: 'Rain', icon: CloudRain },
  space: { label: 'Space', icon: Orbit },
  ocean: { label: 'Ocean', icon: Waves },
  wind: { label: 'Wind', icon: Wind },
};

/**
 * Compact ambient sound control: a pill that opens a small panel with one
 * toggle and one volume slider per soundscape, plus a master mute. Nothing
 * plays until the user turns a sound on.
 */
export function AmbientControls() {
  const [open, setOpen] = useState(false);
  const playing = useStore(ambientEngine.state, (s) => s.playing);
  const muted = useStore(ambientEngine.state, (s) => s.muted);
  const mix = usePreferencesStore((s) => s.prefs.ambient);
  const update = usePreferencesStore((s) => s.update);
  const toast = useAppStore((s) => s.toast);
  const panelId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const anyPlaying = AMBIENT_CHANNELS.some((c) => playing[c]);

  // Keep engine volumes in sync with the stored mix.
  useEffect(() => {
    for (const c of AMBIENT_CHANNELS) ambientEngine.setVolume(c, mix[c].volume);
  }, [mix]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
        rootRef.current?.querySelector<HTMLButtonElement>('button')?.focus();
      }
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [open]);

  const save = (channel: AmbientChannel, patch: Partial<{ enabled: boolean; volume: number }>) =>
    update({ ambient: { ...mix, [channel]: { ...mix[channel], ...patch } } }).catch(() => toast('Could not save the sound mix.', 'error'));

  const toggle = (channel: AmbientChannel) => {
    if (playing[channel]) {
      ambientEngine.stop(channel);
      void save(channel, { enabled: false });
    } else {
      ambientEngine.setVolume(channel, mix[channel].volume);
      if (!ambientEngine.start(channel)) {
        toast('This browser cannot play generated sound.', 'error');
        return;
      }
      void save(channel, { enabled: true });
    }
  };

  /** The pill itself: resumes the remembered mix, or stops everything. */
  const quickToggle = () => {
    if (anyPlaying) {
      ambientEngine.stopAll();
      return;
    }
    const channels = AMBIENT_CHANNELS.filter((c) => mix[c].enabled);
    for (const c of channels.length ? channels : (['rain'] as const)) {
      ambientEngine.setVolume(c, mix[c].volume);
      ambientEngine.start(c);
    }
  };

  if (!ambientEngine.isSupported) return null;

  return (
    <div ref={rootRef} className="relative inline-flex">
      <div className="inline-flex items-center rounded-full border border-line-strong bg-[#0a1020]/70 backdrop-blur">
        <button
          type="button"
          className="inline-flex h-10 items-center gap-2 rounded-l-full pr-2 pl-4 text-sm text-ink-muted hover:text-ink"
          aria-pressed={anyPlaying}
          onClick={quickToggle}
        >
          {anyPlaying ? <Volume2 size={16} className="text-lavender" aria-hidden="true" /> : <VolumeX size={16} aria-hidden="true" />}
          Ambient
        </button>
        <button
          type="button"
          className="inline-grid h-10 w-9 place-items-center rounded-r-full text-ink-muted hover:text-ink"
          aria-label="Ambient sound settings"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((o) => !o)}
        >
          <ChevronDown size={16} className={cn('transition-transform', open && 'rotate-180')} aria-hidden="true" />
        </button>
      </div>

      {open && (
        <div
          id={panelId}
          role="group"
          aria-label="Ambient sound"
          className="vs-glass absolute bottom-full left-1/2 z-30 mb-3 w-[min(19rem,calc(100vw-2rem))] -translate-x-1/2 p-4 text-left"
        >
          <div className="mb-3 flex items-center justify-between">
            <p className="text-sm font-medium text-ink">Ambient sound</p>
            <button
              type="button"
              className="vs-btn vs-btn-quiet vs-btn-sm !px-2.5"
              aria-pressed={muted}
              onClick={() => ambientEngine.setMuted(!muted)}
            >
              {muted ? <VolumeX size={14} aria-hidden="true" /> : <Volume2 size={14} aria-hidden="true" />}
              {muted ? 'Muted' : 'Mute all'}
            </button>
          </div>
          <ul className="flex flex-col gap-3">
            {AMBIENT_CHANNELS.map((c) => {
              const Icon = META[c].icon;
              return (
                <li key={c} className="flex items-center gap-3">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={playing[c]}
                    aria-label={META[c].label}
                    onClick={() => toggle(c)}
                    className={cn(
                      'inline-flex h-9 w-24 shrink-0 items-center gap-2 rounded-full border px-3 text-sm transition-colors',
                      playing[c] ? 'border-lavender/60 bg-lavender/15 text-ink' : 'border-line text-ink-muted hover:text-ink',
                    )}
                  >
                    <Icon size={15} aria-hidden="true" />
                    {META[c].label}
                  </button>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={mix[c].volume}
                    style={{ '--fill': `${mix[c].volume * 100}%` } as React.CSSProperties}
                    aria-label={`${META[c].label} volume`}
                    className="min-w-0 flex-1"
                    onChange={(e) => {
                      const volume = Number(e.target.value);
                      ambientEngine.setVolume(c, volume);
                      void save(c, { volume });
                    }}
                  />
                </li>
              );
            })}
          </ul>
          <p className="mt-3 text-xs leading-relaxed text-ink-faint">Generated live in your browser. No recordings, nothing downloaded.</p>
        </div>
      )}
    </div>
  );
}
