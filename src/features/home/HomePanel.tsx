'use client';

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, ArrowUpRight, Play, Sparkles, Wind } from 'lucide-react';
import type { AppMode, ThoughtCategory } from '@/types';
import { thoughtsRepository } from '@/lib/storage/thoughtsRepository';
import { THOUGHT_MAX_LENGTH } from '@/lib/validation/schemas';
import { soundEngine } from '@/lib/audio/soundEngine';
import { emitCoreSignal } from '@/store/coreStore';
import { useAppStore } from '@/store/appStore';
import { usePreferencesStore } from '@/store/preferencesStore';
import { useFocusSessions, useThoughts } from '@/hooks/useLiveData';
import { startOfLocalDay } from '@/lib/utils/time';
import { Sculpture } from '@/components/sculpture/Sculpture';
import { CATEGORY_OPTIONS } from '@/features/clear/categories';
import { computeFocusStats } from '@/features/focus/stats';
import { focusStore } from '@/features/focus/focusInstance';
import { cn } from '@/lib/utils/cn';

const LIFT_MS = 900;

/** Starts a focus session (unless one is already active) and opens Focus. */
export async function startFocusFromAnywhere(onNavigate: (m: AppMode) => void) {
  const { timer } = focusStore.getState();
  if (timer.status === 'idle' || timer.status === 'completed') {
    const minutes = usePreferencesStore.getState().prefs.defaultFocusDuration;
    const isFocus = timer.status === 'idle' ? !timer.kind : !timer.session.kind;
    if (!isFocus || timer.plannedSeconds !== minutes * 60 || timer.status === 'completed') {
      await focusStore.getState().setPlannedMinutes(minutes, 'focus');
    }
    await focusStore.getState().start();
  }
  onNavigate('focus');
}

function TodayLine({ onNavigate }: { onNavigate: (m: AppMode) => void }) {
  const thoughts = useThoughts();
  const sessions = useFocusSessions();
  const goal = usePreferencesStore((s) => s.prefs.dailyGoalMinutes);
  const [now] = useState(() => Date.now());
  const summary = useMemo(() => {
    if (thoughts.status !== 'ready' || sessions.status !== 'ready') return null;
    const today = startOfLocalDay(now);
    const saved = thoughts.data.filter((t) => t.createdAt >= today).length;
    const minutes = Math.floor(computeFocusStats(sessions.data, now).todayFocusedSeconds / 60);
    return { saved, minutes, total: thoughts.data.length };
  }, [thoughts, sessions, now]);
  if (!summary) return <p className="h-5" aria-hidden="true" />;
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-ink-muted">
      <p data-testid="today-summary">
        <span className="text-ink">Today</span>
        <span className="mx-2 text-ink-faint" aria-hidden="true">·</span>
        {summary.saved === 1 ? '1 thought' : `${summary.saved} thoughts`}
        <span className="mx-2 text-ink-faint" aria-hidden="true">·</span>
        {summary.minutes} of {goal} min focus
      </p>
      {summary.total > 0 && (
        <a
          href="#galaxy"
          onClick={(e) => {
            e.preventDefault();
            onNavigate('galaxy');
          }}
          className="inline-flex items-center gap-1 text-lavender hover:text-ink"
        >
          Open your galaxy <ArrowUpRight size={14} aria-hidden="true" />
        </a>
      )}
    </div>
  );
}

/**
 * HOME — the editorial entry point: write a thought, keep it (it becomes a
 * star in the Galaxy) or let it go, and start a focus session.
 *
 * - Save: validated and written to IndexedDB, then acknowledged by the sculpture.
 * - Let it go: the draft is discarded. It is never written anywhere.
 */
export function HomePanel({ onNavigate }: { onNavigate: (m: AppMode) => void }) {
  const [content, setContent] = useState('');
  const [category, setCategory] = useState<ThoughtCategory | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [leaving, setLeaving] = useState<{ text: string; key: number; kind: 'save' | 'release' } | null>(null);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const toast = useAppStore((s) => s.toast);
  const showInGalaxy = useAppStore((s) => s.showInGalaxy);
  const fieldId = useId();
  const hintId = useId();
  const errorId = useId();
  const categoryName = useId();
  const headingId = useId();

  // The field is server-rendered and usable before hydration. Adopt what was
  // typed by then; the next render would otherwise reset it to the empty state.
  useLayoutEffect(() => {
    const typed = textareaRef.current?.value;
    if (typed) setContent(typed);
  }, []);

  useEffect(() => {
    if (!leaving) return;
    const t = window.setTimeout(() => setLeaving(null), LIFT_MS);
    return () => window.clearTimeout(t);
  }, [leaving]);

  // Auto-size the composer: one line at rest, growing with the text.
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 220)}px`;
  }, [content]);

  const trimmed = content.trim();
  const remaining = THOUGHT_MAX_LENGTH - content.length;

  const save = async () => {
    if (!trimmed || busy) return;
    setBusy(true);
    setError(null);
    try {
      const thought = await thoughtsRepository.create({ content, category });
      setLeaving({ text: content, key: Date.now(), kind: 'save' });
      setContent('');
      setCategory(null);
      setSavedId(thought.id);
      setAnnouncement('Thought saved to your galaxy.');
      emitCoreSignal('save');
      soundEngine.play('save');
    } catch (e) {
      // Keep the text so nothing the user wrote is lost on a failed save.
      const message = e instanceof Error ? e.message : 'Could not save the thought.';
      setError(message);
      toast(message, 'error');
    } finally {
      setBusy(false);
      textareaRef.current?.focus();
    }
  };

  const release = () => {
    if (!trimmed) return;
    setLeaving({ text: content, key: Date.now(), kind: 'release' });
    setContent('');
    setCategory(null);
    setError(null);
    setSavedId(null);
    setAnnouncement('Let go. Nothing was saved.');
    emitCoreSignal('release');
    soundEngine.play('release');
    textareaRef.current?.focus();
  };

  return (
    <section
      aria-labelledby={headingId}
      className="relative mx-auto grid w-full max-w-[110rem] flex-1 grid-cols-1 content-start px-5 sm:px-8 lg:grid-cols-[minmax(0,36rem)_minmax(0,1fr)] lg:content-center lg:px-10 xl:px-16"
    >
      {/* The sculpture: right column on desktop, a compact hero on phones. */}
      <div className="pointer-events-none relative -mx-5 h-[clamp(7.5rem,32dvh-2.5rem,22rem)] sm:-mx-8 lg:order-2 lg:mx-0 lg:-mr-10 lg:h-[min(78dvh,52rem)] xl:-mr-16 2xl:h-[min(72dvh,46rem)]">
        <Sculpture className="absolute inset-0 lg:-inset-x-[8%] lg:-inset-y-[4%]" />
      </div>

      <div className="relative z-10 flex flex-col gap-5 pb-10 sm:gap-6 lg:order-1 lg:gap-8 lg:py-16">
        <div className="flex flex-col gap-3 sm:gap-4">
          <p className="vs-kicker">A personal universe for your mind</p>
          <h1
            id={headingId}
            tabIndex={-1}
            className="font-display text-[clamp(2.5rem,11vw,3.75rem)] leading-[0.98] font-normal text-ink outline-none lg:text-[clamp(4rem,5.6vw,5.75rem)]"
          >
            Clear your mind.
          </h1>
          <p className="max-w-md text-[0.95rem] leading-relaxed text-ink-muted max-lg:[@media(max-height:740px)]:hidden sm:text-base">
            Write down what is taking up space. Keep it as a star in your galaxy, or let it go.
          </p>
        </div>

        <form
          className="relative flex flex-col gap-3"
          aria-label="Write a thought"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <label htmlFor={fieldId} className="sr-only">
            What&apos;s on your mind?
          </label>
          <div className="vs-composer relative flex items-end gap-2 p-1.5 pl-4">
            <textarea
              id={fieldId}
              ref={textareaRef}
              rows={1}
              className="vs-scroll block max-h-56 min-h-11 w-full resize-none bg-transparent py-2.5 text-base leading-relaxed text-ink outline-none placeholder:text-ink-faint"
              placeholder="What's on your mind?"
              value={content}
              maxLength={THOUGHT_MAX_LENGTH}
              onChange={(e) => {
                setContent(e.target.value);
                if (error) setError(null);
                if (savedId) setSavedId(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void save();
                }
              }}
              aria-invalid={!!error}
              aria-describedby={error ? `${hintId} ${errorId}` : hintId}
            />
            <button
              type="submit"
              className="vs-btn vs-btn-primary size-11 shrink-0 !rounded-xl !p-0"
              disabled={!trimmed || busy}
              aria-label="Save thought"
              title="Save thought (Enter)"
            >
              <ArrowRight size={18} aria-hidden="true" />
            </button>
            {leaving && (
              <p
                key={leaving.key}
                aria-hidden="true"
                className={cn(
                  'pointer-events-none absolute inset-x-4 top-1.5 truncate py-2.5 text-base text-ink',
                  leaving.kind === 'save' ? 'thought-lift' : 'thought-dissolve',
                )}
              >
                {leaving.text}
              </p>
            )}
          </div>

          {trimmed && (
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <fieldset className="min-w-0">
              <legend className="sr-only">Category</legend>
              <div className="flex flex-wrap gap-1.5">
                {CATEGORY_OPTIONS.map((c) => (
                  <label key={c.label} className="vs-chip cursor-pointer has-[:checked]:border-lavender/60 has-[:checked]:bg-lavender/12 has-[:checked]:text-ink has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-lavender">
                    <input
                      type="radio"
                      className="sr-only"
                      name={categoryName}
                      value={c.id ?? 'none'}
                      checked={category === c.id}
                      onChange={() => setCategory(c.id)}
                    />
                    <span className="size-2 rounded-full" style={{ background: c.color }} aria-hidden="true" />
                    {c.label}
                  </label>
                ))}
              </div>
            </fieldset>
            <button type="button" className="vs-btn vs-btn-quiet vs-btn-sm" onClick={release} disabled={!trimmed}>
              <Wind size={15} aria-hidden="true" />
              Let it go
            </button>
          </div>
          )}

          <p id={hintId} className="text-xs text-ink-faint max-lg:[@media(max-height:740px)]:sr-only">
            Enter saves · Shift + Enter adds a line · Stored only on this device
            {remaining < 200 && <span className="ml-2 text-ink-muted">{remaining} characters left</span>}
          </p>
          {error && (
            <p id={errorId} role="alert" className="text-sm text-danger">
              {error}
            </p>
          )}
          <p role="status" aria-live="polite" className="text-sm text-ink-muted">
            {announcement}
            {savedId && (
              <a
                href="#galaxy"
                className="ml-2 text-lavender hover:text-ink"
                onClick={(e) => {
                  e.preventDefault();
                  showInGalaxy(savedId);
                  onNavigate('galaxy');
                }}
              >
                View in galaxy
              </a>
            )}
          </p>
        </form>

        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className="vs-btn vs-btn-primary !px-6" onClick={() => void startFocusFromAnywhere(onNavigate)}>
            <Play size={16} className="fill-current" aria-hidden="true" />
            Start focus
          </button>
          <a
            href="#explore"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('explore');
            }}
            className="vs-btn vs-btn-quiet"
          >
            <Sparkles size={16} aria-hidden="true" />
            Explore playgrounds
          </a>
        </div>

        <TodayLine onNavigate={onNavigate} />
      </div>
    </section>
  );
}
