'use client';

import { useId, useMemo, useState } from 'react';
import { Play } from 'lucide-react';
import { sessionKind, type AppMode, type FocusSession } from '@/types';
import { useFocusSessions, useThoughts } from '@/hooks/useLiveData';
import { usePreferencesStore } from '@/store/preferencesStore';
import { categoryMeta } from '@/features/clear/categories';
import { cn } from '@/lib/utils/cn';
import { APP_LOCALE } from '@/lib/utils/time';
import {
  addDays,
  focusBuckets,
  formatHoursMinutes,
  goalStreak,
  heatmap,
  inRange,
  monthlyTotals,
  rangeFromDays,
  resolveRange,
  startOfDay,
  summarize,
  thoughtBuckets,
  type DateRange,
  type RangePreset,
} from './insightsData';

const PRESETS: ReadonlyArray<{ id: RangePreset; label: string; short: string }> = [
  { id: 'week', label: 'This week', short: 'Week' },
  { id: '7d', label: 'Last 7 days', short: '7 days' },
  { id: '30d', label: 'Last 30 days', short: '30 days' },
  { id: '90d', label: 'Last 90 days', short: '90 days' },
  { id: 'custom', label: 'Custom range', short: 'Custom' },
];

const dayFmt = new Intl.DateTimeFormat(APP_LOCALE, { weekday: 'short', day: 'numeric', month: 'short' });
const timeFmt = new Intl.DateTimeFormat(APP_LOCALE, { hour: '2-digit', minute: '2-digit' });
const isoDay = (ts: number) => {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const parseIsoDay = (v: string) => {
  const [y, m, d] = v.split('-').map(Number);
  return y && m && d ? new Date(y, m - 1, d).getTime() : NaN;
};

function sessionWhen(s: FocusSession, now: number): string {
  const day = startOfDay(s.endedAt);
  const today = startOfDay(now);
  const prefix = day === today ? 'Today' : day === addDays(today, -1) ? 'Yesterday' : dayFmt.format(s.endedAt);
  return `${prefix} ${timeFmt.format(s.endedAt)}`;
}

const KIND_LABEL = { focus: 'Focus', 'short-break': 'Short break', 'long-break': 'Long break' } as const;
const STATUS_LABEL = { completed: 'Completed', canceled: 'Stopped early', interrupted: 'Interrupted' } as const;

function SectionTitle({ id, children, aside }: { id: string; children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <div className="mb-4 flex items-baseline justify-between gap-3">
      <h2 id={id} className="text-[1.05rem] font-medium text-ink">
        {children}
      </h2>
      {aside}
    </div>
  );
}

/** Horizontal bars, one row per bucket (the reference's weekday rows). */
function BarRows({ buckets, max }: { buckets: Array<{ start: number; label: string; seconds: number }>; max: number }) {
  return (
    <ul className="flex flex-col gap-3.5" aria-hidden="true">
      {buckets.map((b) => (
        <li key={b.start} className="grid grid-cols-[3.25rem_1fr_4.25rem] items-center gap-3 text-sm">
          <span className="text-ink-muted">{b.label}</span>
          <span className="h-2.5 overflow-hidden rounded-full bg-lavender/10">
            <span
              className="block h-full rounded-full bg-gradient-to-r from-violet to-lavender"
              style={{ width: `${max ? Math.max(b.seconds > 0 ? 3 : 0, (b.seconds / max) * 100) : 0}%` }}
            />
          </span>
          <span className="vs-tabular text-right text-ink-muted">{b.seconds ? formatHoursMinutes(b.seconds) : '—'}</span>
        </li>
      ))}
    </ul>
  );
}

/** Vertical columns for longer ranges and monthly trends. */
function Columns({ items, format }: { items: Array<{ start: number; label: string; value: number }>; format: (v: number) => string }) {
  const max = Math.max(1, ...items.map((i) => i.value));
  const step = Math.ceil(items.length / 8);
  return (
    <div aria-hidden="true">
      <div className="flex h-36 items-end gap-[3px]">
        {items.map((i) => (
          <div key={i.start} className="group relative flex h-full flex-1 items-end" title={`${i.label}: ${format(i.value)}`}>
            <span
              className={cn('block w-full rounded-t-[3px]', i.value ? 'bg-gradient-to-t from-violet/70 to-lavender' : 'bg-lavender/10')}
              style={{ height: i.value ? `${Math.max(4, (i.value / max) * 100)}%` : '3px' }}
            />
          </div>
        ))}
      </div>
      <div className="mt-2 flex gap-[3px] text-[0.6875rem] text-ink-faint">
        {items.map((i, k) => (
          <span key={i.start} className="flex-1 truncate text-center">
            {k % step === 0 ? i.label : ''}
          </span>
        ))}
      </div>
    </div>
  );
}

function DataTable({ caption, rows, headers }: { caption: string; headers: [string, string]; rows: Array<[string, string]> }) {
  return (
    <table className="sr-only">
      <caption>{caption}</caption>
      <thead>
        <tr>
          <th scope="col">{headers[0]}</th>
          <th scope="col">{headers[1]}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(([a, b]) => (
          <tr key={a}>
            <th scope="row">{a}</th>
            <td>{b}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function InsightsPanel({ onNavigate }: { onNavigate: (m: AppMode) => void }) {
  const sessions = useFocusSessions();
  const thoughts = useThoughts();
  const goalMinutes = usePreferencesStore((s) => s.prefs.dailyGoalMinutes);
  const [preset, setPreset] = useState<RangePreset>('week');
  const [now] = useState(() => Date.now());
  const [custom, setCustom] = useState(() => ({ from: isoDay(addDays(startOfDay(now), -13)), to: isoDay(now) }));
  const [sessionLimit, setSessionLimit] = useState(8);
  const ids = { heading: useId(), focus: useId(), heat: useId(), recent: useId(), trend: useId(), activity: useId(), cats: useId(), goals: useId(), };

  const range: DateRange = useMemo(() => {
    if (preset !== 'custom') return resolveRange(preset, now);
    const from = parseIsoDay(custom.from);
    const to = parseIsoDay(custom.to);
    if (!Number.isFinite(from) || !Number.isFinite(to)) return resolveRange('7d', now);
    return rangeFromDays(from, Math.min(to, startOfDay(now) + 0));
  }, [preset, custom, now]);

  const s = sessions.status === 'ready' ? sessions.data : null;
  const t = thoughts.status === 'ready' ? thoughts.data : null;
  const ready = s !== null && t !== null;

  const view = useMemo(() => {
    if (!s || !t) return null;
    const buckets = focusBuckets(s, range);
    return {
      summary: summarize(s, t, range, goalMinutes),
      buckets,
      maxBucket: Math.max(0, ...buckets.map((b) => b.seconds)),
      months: monthlyTotals(s, range.to - 1, 6),
      heat: heatmap(s, Math.min(range.to - 1, now), goalMinutes, 18, now),
      thoughtActivity: thoughtBuckets(t, range),
      streak: goalStreak(s, goalMinutes, now),
      inRangeSessions: s.filter((x) => inRange(x.endedAt, range)),
      longestFocus: Math.max(0, ...s.filter((x) => sessionKind(x) === 'focus' && inRange(x.endedAt, range)).map((x) => x.actualFocusedSeconds)),
    };
  }, [s, t, range, goalMinutes, now]);

  const rangeLabel = `${dayFmt.format(range.from)} – ${dayFmt.format(range.to - 1)}`;
  const today = startOfDay(now);
  const nothingYet = ready && s.length === 0 && t.length === 0;

  return (
    <section aria-labelledby={ids.heading} className="mx-auto flex w-full max-w-[110rem] flex-1 flex-col px-5 pt-6 pb-16 sm:px-8 lg:px-10 lg:pt-10">
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 id={ids.heading} tabIndex={-1} className="sr-only">
            Insights
          </h1>
          <p className="font-display text-[2rem] leading-tight text-ink outline-none sm:text-[2.4rem]" aria-hidden="true">
            {PRESETS.find((p) => p.id === preset)?.label}
          </p>
          <p className="text-sm text-ink-muted">{rangeLabel}</p>
        </div>
        <div className="flex max-w-full min-w-0 flex-col items-start gap-3 sm:items-end">
          <div className="vs-segment max-w-full flex-wrap max-[400px]:rounded-[1.25rem]" role="radiogroup" aria-label="Period">
            {PRESETS.map((p) => (
              <button key={p.id} type="button" role="radio" aria-checked={preset === p.id} onClick={() => setPreset(p.id)}>
                {p.short}
              </button>
            ))}
          </div>
        {preset === 'custom' && (
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1 text-xs text-ink-muted">
              From
              <input type="date" className="vs-input !py-2 text-sm" value={custom.from} max={custom.to} onChange={(e) => setCustom((c) => ({ ...c, from: e.target.value }))} />
            </label>
            <label className="flex flex-col gap-1 text-xs text-ink-muted">
              To
              <input type="date" className="vs-input !py-2 text-sm" value={custom.to} min={custom.from} max={isoDay(now)} onChange={(e) => setCustom((c) => ({ ...c, to: e.target.value }))} />
            </label>
          </div>
        )}
        </div>
      </div>

      {!ready && sessions.status !== 'error' && thoughts.status !== 'error' && <p className="py-16 text-center text-sm text-ink-muted">Loading…</p>}
      {(sessions.status === 'error' || thoughts.status === 'error') && (
        <p role="alert" className="py-16 text-center text-sm text-danger">
          {sessions.status === 'error' ? sessions.message : thoughts.status === 'error' ? thoughts.message : ''}
        </p>
      )}

      {nothingYet && (
        <div className="flex flex-1 flex-col items-center justify-center gap-4 py-16 text-center">
          <p className="font-display text-3xl text-ink">Nothing to measure yet.</p>
          <p className="max-w-md text-sm text-ink-muted">Insights are built only from what you do here: finished focus sessions and saved thoughts. Start a session and your rhythm appears.</p>
          <button type="button" className="vs-btn vs-btn-primary" onClick={() => onNavigate('focus')}>
            <Play size={15} className="fill-current" aria-hidden="true" />
            Start a focus session
          </button>
        </div>
      )}

      {view && !nothingYet && (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-x-14 gap-y-14 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
          {/* Focus time */}
          <section aria-labelledby={ids.focus} className="min-w-0 lg:border-r lg:border-line lg:pr-14">
            <h2 id={ids.focus} className="sr-only">
              Focus time
            </h2>
            <p className="vs-tabular text-[clamp(3rem,7vw,4.5rem)] leading-none font-light tracking-tight text-ink" data-testid="insights-total">
              {formatHoursMinutes(view.summary.focusedSeconds)}
            </p>
            <p className="mt-2 text-ink-muted">Focus time</p>
            <p className="mt-1 text-sm text-ink-faint">
              {view.summary.completed} completed · {view.summary.partial} partial · {view.summary.breaks} breaks
              {view.summary.activeDays > 0 && ` · ${formatHoursMinutes(view.summary.averagePerActiveDay)} per active day`}
            </p>
            <div className="mt-9">
              {view.buckets.length <= 7 ? (
                <BarRows buckets={view.buckets} max={view.maxBucket} />
              ) : (
                <Columns items={view.buckets.map((b) => ({ start: b.start, label: b.label, value: b.seconds }))} format={formatHoursMinutes} />
              )}
              <DataTable
                caption={`Focus time per ${view.buckets.length > 31 ? 'week' : 'day'}, ${rangeLabel}`}
                headers={['Period', 'Focus time']}
                rows={view.buckets.map((b) => [b.label, formatHoursMinutes(b.seconds)])}
              />
            </div>
            <dl className="mt-10 grid grid-cols-2 gap-x-6 gap-y-5 border-t border-line pt-6 sm:grid-cols-4" data-testid="focus-period-stats">
              {[
                ['Sessions', String(view.summary.completed + view.summary.partial)],
                ['Active days', `${view.summary.activeDays} of ${range.days.filter((d) => d <= now).length}`],
                [
                  'Average session',
                  view.summary.completed + view.summary.partial
                    ? formatHoursMinutes(view.summary.focusedSeconds / (view.summary.completed + view.summary.partial))
                    : '—',
                ],
                ['Longest session', view.longestFocus ? formatHoursMinutes(view.longestFocus) : '—'],
              ].map(([k, v]) => (
                <div key={k}>
                  <dt className="text-xs text-ink-faint">{k}</dt>
                  <dd className="vs-tabular mt-1 text-lg text-ink">{v}</dd>
                </div>
              ))}
            </dl>
          </section>

          <div className="flex min-w-0 flex-col gap-12">
            {/* Contribution heatmap */}
            <section aria-labelledby={ids.heat}>
              <SectionTitle id={ids.heat} aside={<span className="text-xs text-ink-faint">Last 18 weeks · daily goal {goalMinutes} min</span>}>
                Contribution
              </SectionTitle>
              <div
                className="grid w-full max-w-[34rem] grid-flow-col grid-rows-7 gap-[4px] text-[0.6875rem] leading-none text-ink-faint"
                style={{ gridTemplateColumns: `2.25rem repeat(${view.heat.length}, minmax(0, 1fr))` }}
                role="img"
                aria-label={`Focus activity over the last 18 weeks: ${view.heat.flat().filter((c) => c.seconds > 0).length} active days, ${view.heat.flat().filter((c) => c.level === 4).length} days at or above the daily goal.`}
                data-testid="heatmap"
              >
                {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
                  <span key={d} className="flex items-center">
                    {d}
                  </span>
                ))}
                {view.heat.flat().map((c) => (
                  <span
                    key={c.day}
                    title={c.future ? undefined : `${dayFmt.format(c.day)}: ${c.seconds ? formatHoursMinutes(c.seconds) : 'no focus'}`}
                    className={cn(
                      'aspect-square w-full rounded-[4px]',
                      c.future
                        ? 'bg-transparent'
                        : ['bg-lavender/[0.07]', 'bg-violet/35', 'bg-violet/60', 'bg-lavender/80', 'bg-lavender shadow-[0_0_10px_rgb(185_162_255/0.55)]'][c.level],
                      c.day === today && 'outline outline-1 outline-offset-1 outline-ink/70',
                    )}
                  />
                ))}
              </div>
              <div className="mt-3 flex items-center gap-2 text-[0.6875rem] text-ink-faint" aria-hidden="true">
                Less
                {['bg-lavender/[0.07]', 'bg-violet/35', 'bg-violet/60', 'bg-lavender/80', 'bg-lavender'].map((c) => (
                  <span key={c} className={cn('size-[11px] rounded-[3px]', c)} />
                ))}
                Goal met
              </div>
            </section>

            {/* Session history */}
            <section aria-labelledby={ids.recent}>
              <SectionTitle id={ids.recent} aside={<span className="text-xs text-ink-faint">{view.inRangeSessions.length} in period</span>}>
                Recent sessions
              </SectionTitle>
              {view.inRangeSessions.length === 0 ? (
                <p className="text-sm text-ink-muted">No sessions in this period.</p>
              ) : (
                <table className="w-full text-sm" data-testid="session-table">
                  <caption className="sr-only">Sessions in the selected period, newest first</caption>
                  <thead className="sr-only">
                    <tr>
                      <th scope="col">Type</th>
                      <th scope="col">Duration</th>
                      <th scope="col">Outcome</th>
                      <th scope="col">Ended</th>
                    </tr>
                  </thead>
                  <tbody>
                    {view.inRangeSessions.slice(0, sessionLimit).map((x) => {
                      const kind = sessionKind(x);
                      return (
                        <tr key={x.id} className="border-b border-line/70 last:border-b-0">
                          <td className="py-3 pr-3">
                            <span className="flex items-center gap-3">
                              <span className={cn('grid size-7 place-items-center rounded-full border', kind === 'focus' ? 'border-lavender/40 text-lavender' : 'border-cyan/30 text-cyan')} aria-hidden="true">
                                <Play size={11} className="fill-current" />
                              </span>
                              <span className="text-ink">{KIND_LABEL[kind]}</span>
                            </span>
                          </td>
                          <td className="vs-tabular py-3 pr-3 text-ink">{formatHoursMinutes(x.actualFocusedSeconds) === '0m' ? '<1m' : formatHoursMinutes(x.actualFocusedSeconds)}</td>
                          <td className="py-3 pr-3 text-ink-muted max-sm:hidden">{STATUS_LABEL[x.status]}</td>
                          <td className="py-3 text-right text-ink-muted">{sessionWhen(x, now)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
              {view.inRangeSessions.length > sessionLimit && (
                <button type="button" className="vs-btn vs-btn-quiet vs-btn-sm mt-3" onClick={() => setSessionLimit((l) => l + 20)}>
                  Show more sessions
                </button>
              )}
            </section>
          </div>

          {/* Second row: trends, thinking, categories, goals */}
          <div className="grid grid-cols-[minmax(0,1fr)] gap-x-14 gap-y-12 border-t border-line pt-12 sm:grid-cols-2 lg:col-span-2 xl:grid-cols-4">
            <section aria-labelledby={ids.trend}>
              <SectionTitle id={ids.trend}>Monthly trend</SectionTitle>
              <Columns items={view.months.map((m) => ({ start: m.start, label: m.label, value: m.seconds }))} format={formatHoursMinutes} />
              <DataTable caption="Focus time per month" headers={['Month', 'Focus time']} rows={view.months.map((m) => [m.label, formatHoursMinutes(m.seconds)])} />
            </section>

            <section aria-labelledby={ids.activity}>
              <SectionTitle id={ids.activity} aside={<span className="text-xs text-ink-faint">{view.summary.thoughtsCreated} saved</span>}>
                Thought activity
              </SectionTitle>
              {view.summary.thoughtsCreated === 0 ? (
                <p className="text-sm text-ink-muted">No thoughts saved in this period.</p>
              ) : (
                <>
                  <Columns items={view.thoughtActivity.map((b) => ({ start: b.start, label: b.label, value: b.count }))} format={(v) => `${v} thoughts`} />
                  <p className="mt-3 text-xs text-ink-faint">
                    {view.summary.favorites} favorites · {view.summary.linked} connected
                  </p>
                  <DataTable caption="Thoughts saved per period" headers={['Period', 'Thoughts']} rows={view.thoughtActivity.map((b) => [b.label, String(b.count)])} />
                </>
              )}
            </section>

            <section aria-labelledby={ids.cats}>
              <SectionTitle id={ids.cats}>Categories</SectionTitle>
              {view.summary.categories.length === 0 ? (
                <p className="text-sm text-ink-muted">Categories appear once you save thoughts.</p>
              ) : (
                <ul className="flex flex-col gap-3" data-testid="category-distribution">
                  {view.summary.categories.map((c) => {
                    const meta = categoryMeta(c.id);
                    const pct = Math.round((c.count / view.summary.thoughtsCreated) * 100);
                    return (
                      <li key={meta.label} className="text-sm">
                        <div className="mb-1.5 flex justify-between gap-2">
                          <span className="flex items-center gap-2 text-ink">
                            <span className="size-2 rounded-full" style={{ background: meta.color }} aria-hidden="true" />
                            {meta.id ? meta.label : 'Unsorted'}
                          </span>
                          <span className="vs-tabular text-ink-muted">
                            {c.count} · {pct}%
                          </span>
                        </div>
                        <span className="block h-1.5 overflow-hidden rounded-full bg-lavender/10" aria-hidden="true">
                          <span className="block h-full rounded-full" style={{ width: `${pct}%`, background: meta.color }} />
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            <section aria-labelledby={ids.goals}>
              <SectionTitle id={ids.goals}>Goals</SectionTitle>
              <dl className="grid grid-cols-2 gap-x-6 gap-y-5">
                {[
                  ['Daily goal', `${goalMinutes} min`],
                  ['Days met', `${view.summary.goalDays} of ${range.days.filter((d) => d <= now).length}`],
                  ['Current streak', `${view.streak} ${view.streak === 1 ? 'day' : 'days'}`],
                  ['Best day', view.summary.bestDay ? formatHoursMinutes(view.summary.bestDay.seconds) : '—'],
                ].map(([k, v]) => (
                  <div key={k}>
                    <dt className="text-xs text-ink-faint">{k}</dt>
                    <dd className="vs-tabular mt-1 text-xl text-ink">{v}</dd>
                  </div>
                ))}
              </dl>
              <p className="mt-4 text-xs text-ink-faint">Change the daily goal in Settings → Focus.</p>
            </section>
          </div>
        </div>
      )}
    </section>
  );
}
