'use client';

import { useCallback, useEffect, useId, useMemo, useRef, useState, type MouseEvent } from 'react';
import { BarChart3, Check, Coffee, Maximize2, Minimize2, Pause, Play, RotateCcw } from 'lucide-react';
import { FOCUS_MAX_MINUTES, focusMinutesSchema, firstIssueMessage } from '@/lib/validation/schemas';
import { formatClock, formatDuration, startOfLocalDay } from '@/lib/utils/time';
import { usePreferencesStore } from '@/store/preferencesStore';
import { useAppStore } from '@/store/appStore';
import { useFocusSessions } from '@/hooks/useLiveData';
import { ConfirmDialog } from '@/components/ui/Dialog';
import { cn } from '@/lib/utils/cn';
import type { AppMode, FocusKind, Preferences } from '@/types';
import { focusStore, useFocus } from './focusInstance';
import { elapsedMs, kindOf, progress, remainingMs } from './timerMachine';
import { computeFocusStats } from './stats';
import { FocusSky } from './FocusSky';
import { AmbientControls } from './AmbientControls';

const FOCUS_PRESETS = [15, 25, 50, 90] as const;
const BREAK_PRESETS: Record<Exclude<FocusKind, 'focus'>, readonly number[]> = {
  'short-break': [5, 10],
  'long-break': [15, 20, 30],
};
const KIND_LABEL: Record<FocusKind, string> = { focus: 'Focus', 'short-break': 'Short break', 'long-break': 'Long break' };

/** Pomodoro rhythms: one click sets focus and break lengths together. */
const RHYTHMS = [
  { id: 'classic', label: 'Classic 25 · 5 · 15', focus: 25, short: 5, long: 15 },
  { id: 'deep', label: 'Deep 50 · 10 · 20', focus: 50, short: 10, long: 20 },
  { id: 'gentle', label: 'Gentle 15 · 5 · 15', focus: 15, short: 5, long: 15 },
] as const;

/** Re-render every `ms` while `active`, to show time derived from timestamps. */
function useNow(active: boolean, ms = 250): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const id = window.setInterval(() => setNow(Date.now()), ms);
    return () => window.clearInterval(id);
  }, [active, ms]);
  return now;
}

function useFullscreen(target: React.RefObject<HTMLElement | null>) {
  const [active, setActive] = useState(false);
  const supported = typeof document !== 'undefined' && !!document.fullscreenEnabled;
  useEffect(() => {
    const sync = () => setActive(!!document.fullscreenElement && document.fullscreenElement === target.current);
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, [target]);
  const toggle = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    else void target.current?.requestFullscreen?.().catch(() => {});
  }, [target]);
  return { supported, active, toggle };
}

/** Read the real clock at the moment of the click, not the last rendered tick. */
const focusedSoFar = (timer: Parameters<typeof elapsedMs>[0]) => elapsedMs(timer, Date.now());

const STATUS_LABEL = { idle: 'Ready', running: 'In progress', paused: 'Paused', completed: 'Complete' } as const;

export function FocusPanel({ onNavigate }: { onNavigate: (m: AppMode) => void }) {
  const timer = useFocus((s) => s.timer);
  const hydrated = useFocus((s) => s.hydrated);
  const commandRevision = useFocus((s) => s.row?.commandRevision);
  const prefs = usePreferencesStore((s) => s.prefs);
  const updatePrefs = usePreferencesStore((s) => s.update);
  const toast = useAppStore((s) => s.toast);
  const sessions = useFocusSessions();
  const now = useNow(timer.status === 'running');
  const sceneRef = useRef<HTMLElement>(null);
  const fullscreen = useFullscreen(sceneRef);
  const [customOpen, setCustomOpen] = useState(false);
  const [customValue, setCustomValue] = useState('');
  const [customError, setCustomError] = useState<string | null>(null);
  const [confirmResetRevision, setConfirmResetRevision] = useState<number | null>(null);
  const confirmReset = confirmResetRevision !== null && confirmResetRevision === commandRevision;
  const customId = useId();
  const headingId = useId();
  const gradientId = useId().replace(/:/g, '');

  const kind = kindOf(timer);
  const plannedMinutes = timer.plannedSeconds / 60;
  const editable = timer.status === 'idle' || timer.status === 'completed';
  const remaining = remainingMs(timer, now);
  const pct = progress(timer, now);
  const actions = focusStore.getState();

  const sessionData = sessions.status === 'ready' ? sessions.data : null;
  const day = startOfLocalDay(now);
  const stats = useMemo(() => (sessionData ? computeFocusStats(sessionData, now) : null), [sessionData, now]);
  const completedToday = useMemo(
    () => (sessionData ? sessionData.filter((s) => !s.kind && s.status === 'completed' && s.endedAt >= day).length : 0),
    [sessionData, day],
  );
  const goalSeconds = prefs.dailyGoalMinutes * 60;
  const todaySeconds = stats?.todayFocusedSeconds ?? 0;

  const minutesFor = (k: FocusKind) =>
    k === 'focus' ? prefs.defaultFocusDuration : k === 'short-break' ? prefs.shortBreakMinutes : prefs.longBreakMinutes;

  const switchKind = (k: FocusKind) => {
    if (!editable || k === kind) return;
    void actions.setPlannedMinutes(minutesFor(k), k);
  };

  const startKind = async (k: FocusKind) => {
    await actions.setPlannedMinutes(minutesFor(k), k);
    await focusStore.getState().start();
  };

  const applyCustom = () => {
    const parsed = focusMinutesSchema.safeParse(customValue);
    if (!parsed.success) {
      setCustomError(firstIssueMessage(parsed.error));
      return;
    }
    setCustomError(null);
    void actions.setPlannedMinutes(parsed.data, kind);
  };

  const applyRhythm = (r: (typeof RHYTHMS)[number]) => {
    const patch: Partial<Preferences> = { defaultFocusDuration: r.focus, shortBreakMinutes: r.short, longBreakMinutes: r.long };
    updatePrefs(patch).catch(() => toast('Could not save the rhythm.', 'error'));
    if (editable) void actions.setPlannedMinutes(kind === 'focus' ? r.focus : kind === 'short-break' ? r.short : r.long, kind);
  };

  const requestReset = (e: MouseEvent<HTMLButtonElement>) => {
    e.currentTarget.focus(); // Safari does not focus clicked buttons; the dialog returns focus here.
    // Confirm before discarding more than a minute of focus.
    if (kind === 'focus' && focusedSoFar(timer) > 60_000) setConfirmResetRevision(commandRevision ?? null);
    else void actions.reset();
  };

  const presets = kind === 'focus' ? FOCUS_PRESETS : BREAK_PRESETS[kind];
  const isPreset = (presets as readonly number[]).includes(plannedMinutes);
  const nextBreak: FocusKind = completedToday > 0 && completedToday % 4 === 0 ? 'long-break' : 'short-break';
  const activeRhythm = RHYTHMS.find(
    (r) => r.focus === prefs.defaultFocusDuration && r.short === prefs.shortBreakMinutes && r.long === prefs.longBreakMinutes,
  );

  // Ring geometry (viewBox 200).
  const R = 94;
  const C = 2 * Math.PI * R;
  const angle = pct * Math.PI * 2 - Math.PI / 2;
  const dot = { x: 100 + Math.cos(angle) * R, y: 100 + Math.sin(angle) * R };

  return (
    <section
      ref={sceneRef}
      aria-labelledby={headingId}
      className="relative isolate flex flex-1 flex-col overflow-hidden bg-[#04070f]"
      data-testid="focus-scene"
      data-kind={kind}
    >
      <FocusSky calm={timer.status === 'running'} />
      <h1 id={headingId} tabIndex={-1} className="sr-only">
        Focus
      </h1>

      <div className="relative z-10 flex flex-1 flex-col items-center gap-4 px-4 pt-5 pb-[calc(15dvh+1.25rem)] sm:pt-7">
        {/* Kind selector + secondary controls */}
        <div className="flex w-full max-w-5xl flex-wrap items-center justify-center gap-3 sm:justify-between">
          <div className="vs-segment" role="group" aria-label="Session type">
            {(['focus', 'short-break', 'long-break'] as const).map((k) => (
              <button key={k} type="button" aria-pressed={kind === k} disabled={!editable && kind !== k} onClick={() => switchKind(k)}>
                {KIND_LABEL[k]}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1 max-sm:hidden">
            <button
              type="button"
              className="vs-btn vs-btn-quiet vs-btn-sm"
              onClick={() => onNavigate('insights')}
            >
              <BarChart3 size={15} aria-hidden="true" />
              History
            </button>
            {fullscreen.supported && (
              <button
                type="button"
                className="vs-icon-btn"
                aria-label={fullscreen.active ? 'Exit fullscreen' : 'Fullscreen'}
                aria-pressed={fullscreen.active}
                onClick={fullscreen.toggle}
              >
                {fullscreen.active ? <Minimize2 size={18} aria-hidden="true" /> : <Maximize2 size={18} aria-hidden="true" />}
              </button>
            )}
          </div>
        </div>

        {/* The ring */}
        <div className="flex flex-1 items-center justify-center">
          <div className="relative grid size-[clamp(15rem,min(78vw,50dvh),26rem)] place-items-center">
            <svg viewBox="0 0 200 200" className="absolute inset-0 overflow-visible" aria-hidden="true">
              <defs>
                <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0" stopColor="#d4c7ff" />
                  <stop offset="0.6" stopColor="#b9a2ff" />
                  <stop offset="1" stopColor="#78dfff" />
                </linearGradient>
                <radialGradient id={`${gradientId}-fill`} cx="0.5" cy="0.5" r="0.5">
                  <stop offset="0.72" stopColor="#0a1024" stopOpacity="0" />
                  <stop offset="1" stopColor="#886bff" stopOpacity="0.16" />
                </radialGradient>
              </defs>
              <circle cx="100" cy="100" r={R} fill={`url(#${gradientId}-fill)`} />
              <circle cx="100" cy="100" r={R - 7} fill="none" stroke="rgb(185 162 255 / 0.07)" strokeWidth="0.5" />
              <circle cx="100" cy="100" r={R} fill="none" className="focus-ring-track" strokeWidth="0.9" />
              <g className="focus-ring-arc" opacity={timer.status === 'paused' ? 0.55 : 1} data-testid="focus-ring" data-progress={pct.toFixed(3)}>
                {/* A wide, faint pass under the crisp stroke gives restrained light without a heavy blur. */}
                <circle
                  cx="100"
                  cy="100"
                  r={R}
                  fill="none"
                  stroke={`url(#${gradientId})`}
                  strokeWidth="4.5"
                  strokeLinecap="round"
                  strokeDasharray={C}
                  strokeDashoffset={C * (1 - pct)}
                  transform="rotate(-90 100 100)"
                  opacity="0.18"
                />
                <circle
                  cx="100"
                  cy="100"
                  r={R}
                  fill="none"
                  stroke={`url(#${gradientId})`}
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeDasharray={C}
                  strokeDashoffset={C * (1 - pct)}
                  transform="rotate(-90 100 100)"
                  style={{ filter: 'drop-shadow(0 0 2.5px rgb(170 150 255 / 0.8))' }}
                />
                {(timer.status === 'running' || timer.status === 'paused') && (
                  <g style={{ filter: 'drop-shadow(0 0 5px rgb(200 190 255 / 0.95))' }}>
                    <circle cx={dot.x} cy={dot.y} r="5.5" fill="rgb(200 190 255 / 0.18)" />
                    <circle cx={dot.x} cy={dot.y} r="3" fill="#f1eeff" />
                  </g>
                )}
              </g>
            </svg>

            <div className="relative flex flex-col items-center gap-3 text-center">
              <p className="text-xs tracking-[0.18em] text-ink-muted uppercase" data-testid="focus-kind">
                {KIND_LABEL[kind]}
              </p>
              <p
                className="vs-tabular text-[clamp(3.6rem,15vw,6.4rem)] leading-none font-light tracking-tight text-ink"
                role="timer"
                aria-live="off"
                aria-label={`Remaining time ${formatClock(remaining)}`}
                data-testid="focus-remaining"
              >
                {hydrated ? formatClock(remaining) : '--:--'}
              </p>
              <p className="text-sm text-ink-muted" data-testid="focus-status">
                {STATUS_LABEL[timer.status]}
                {timer.status !== 'idle' && timer.status !== 'completed' && ` · ${plannedMinutes} min`}
              </p>

              <div className="mt-1 flex items-center gap-2">
                {timer.status === 'idle' && (
                  <button type="button" className="vs-btn vs-btn-primary min-w-32 !px-7" onClick={() => void actions.start()} disabled={!hydrated}>
                    <Play size={16} className="fill-current" aria-hidden="true" />
                    Start
                  </button>
                )}
                {timer.status === 'running' && (
                  <button type="button" className="vs-btn vs-btn-primary min-w-32 !px-7" onClick={() => void actions.pause()}>
                    <Pause size={16} className="fill-current" aria-hidden="true" />
                    Pause
                  </button>
                )}
                {timer.status === 'paused' && (
                  <button type="button" className="vs-btn vs-btn-primary min-w-32 !px-7" onClick={() => void actions.resume()}>
                    <Play size={16} className="fill-current" aria-hidden="true" />
                    Resume
                  </button>
                )}
                {(timer.status === 'running' || timer.status === 'paused') && (
                  <button type="button" className="vs-icon-btn border border-line-strong" aria-label="Reset" title="Reset" onClick={requestReset}>
                    <RotateCcw size={16} aria-hidden="true" />
                  </button>
                )}
              </div>
              <AmbientControls />
            </div>
          </div>
        </div>

        {/* Completion, presets and the daily goal */}
        <div className="flex w-full max-w-3xl flex-col items-center gap-3">
          <p className="sr-only" role="status" aria-live="polite">
            {timer.status === 'completed'
              ? kind === 'focus'
                ? `Session complete. ${formatDuration(timer.session.actualFocusedSeconds)} focused.`
                : 'Break complete.'
              : timer.status === 'paused'
                ? 'Timer paused.'
                : timer.status === 'running'
                  ? 'Timer running.'
                  : ''}
          </p>

          {timer.status === 'completed' ? (
            <div className="vs-glass flex flex-col items-center gap-3 px-5 py-4 text-center" data-testid="focus-complete">
              <p className="text-ink">
                {kind === 'focus'
                  ? `You focused for ${formatDuration(timer.session.actualFocusedSeconds)}. It's in your history.`
                  : 'Break complete. Ready when you are.'}
              </p>
              <div className="flex flex-wrap justify-center gap-2">
                <button type="button" className="vs-btn vs-btn-ghost vs-btn-sm" onClick={() => void actions.dismiss()}>
                  <Check size={15} aria-hidden="true" />
                  Done
                </button>
                {kind === 'focus' ? (
                  <button type="button" className="vs-btn vs-btn-primary vs-btn-sm" onClick={() => void startKind(nextBreak)}>
                    <Coffee size={15} aria-hidden="true" />
                    Start {KIND_LABEL[nextBreak].toLowerCase()}
                  </button>
                ) : null}
                <button type="button" className={cn('vs-btn vs-btn-sm', kind === 'focus' ? 'vs-btn-ghost' : 'vs-btn-primary')} onClick={() => void startKind('focus')}>
                  <Play size={15} aria-hidden="true" />
                  {kind === 'focus' ? 'Focus again' : 'Start focus'}
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-2">
              <div className="flex flex-wrap items-center justify-center gap-1.5" role="group" aria-label="Length in minutes">
                {presets.map((p) => (
                  <button
                    key={p}
                    type="button"
                    className="vs-chip vs-tabular"
                    aria-pressed={plannedMinutes === p}
                    disabled={!editable}
                    onClick={() => void actions.setPlannedMinutes(p, kind)}
                  >
                    {p} min
                  </button>
                ))}
                <button
                  type="button"
                  className="vs-chip"
                  aria-pressed={!isPreset}
                  aria-expanded={customOpen}
                  disabled={!editable}
                  onClick={() => setCustomOpen((o) => !o)}
                >
                  {isPreset ? 'Custom' : `${plannedMinutes} min`}
                </button>
              </div>
              {customOpen && editable && (
                <form
                  className="flex items-start gap-2"
                  noValidate
                  onSubmit={(e) => {
                    e.preventDefault();
                    applyCustom();
                  }}
                >
                  <div className="flex flex-col gap-1">
                    <label htmlFor={customId} className="sr-only">
                      Custom length in minutes
                    </label>
                    <input
                      id={customId}
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={FOCUS_MAX_MINUTES}
                      placeholder="Minutes"
                      className="vs-input w-28 !py-2"
                      value={customValue}
                      onChange={(e) => setCustomValue(e.target.value)}
                      aria-invalid={!!customError}
                      aria-describedby={customError ? `${customId}-error` : undefined}
                    />
                    {customError && (
                      <p id={`${customId}-error`} role="alert" className="text-xs text-danger">
                        {customError}
                      </p>
                    )}
                  </div>
                  <button type="submit" className="vs-btn vs-btn-ghost vs-btn-sm mt-0.5" disabled={!customValue}>
                    Set
                  </button>
                </form>
              )}
            </div>
          )}

          <div className="flex w-full flex-wrap items-center justify-center gap-x-6 gap-y-2 text-sm text-ink-muted">
            <div className="flex items-center gap-3" data-testid="daily-goal">
              <span>
                Today <span className="vs-tabular text-ink">{Math.floor(todaySeconds / 60)}</span> / {prefs.dailyGoalMinutes} min
              </span>
              <span
                className="h-1 w-24 overflow-hidden rounded-full bg-lavender/15"
                role="progressbar"
                aria-label="Daily focus goal"
                aria-valuemin={0}
                aria-valuemax={prefs.dailyGoalMinutes}
                aria-valuenow={Math.min(prefs.dailyGoalMinutes, Math.floor(todaySeconds / 60))}
              >
                <span className="block h-full rounded-full bg-lavender" style={{ width: `${Math.min(100, (todaySeconds / goalSeconds) * 100)}%` }} />
              </span>
            </div>
            <label className="flex items-center gap-2">
              <span className="sr-only">Rhythm</span>
              <select
                className="rounded-full border border-line bg-transparent px-3 py-1.5 text-sm text-ink-muted hover:text-ink"
                value={activeRhythm?.id ?? ''}
                onChange={(e) => {
                  const r = RHYTHMS.find((x) => x.id === e.target.value);
                  if (r) applyRhythm(r);
                }}
              >
                {!activeRhythm && <option value="">Custom rhythm</option>}
                {RHYTHMS.map((r) => (
                  <option key={r.id} value={r.id} className="bg-panel">
                    {r.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={confirmReset}
        title="Reset this session?"
        description="The focused time so far is kept in your history as a canceled session."
        confirmLabel="Reset session"
        onCancel={() => setConfirmResetRevision(null)}
        onConfirm={async () => {
          setConfirmResetRevision(null);
          await actions.reset();
        }}
      />
    </section>
  );
}
