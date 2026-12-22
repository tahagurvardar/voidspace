import { sessionKind, type FocusSession, type Thought, type ThoughtCategory } from '@/types';
import { APP_LOCALE } from '@/lib/utils/time';

/**
 * Pure aggregations for Insights. Everything is derived from stored records;
 * nothing is estimated or invented. Days are local calendar days; a session
 * belongs to the day it ended. "Focus time" counts every focused second of
 * focus sessions (completed, canceled or interrupted); breaks never count.
 */

export const DAY_MS = 86_400_000;

export function startOfDay(ts: number): number {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** Calendar arithmetic that survives daylight-saving changes. */
export function addDays(dayStart: number, n: number): number {
  const d = new Date(dayStart);
  d.setDate(d.getDate() + n);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** Monday of the week containing `ts`. */
export function startOfWeek(ts: number): number {
  const day = startOfDay(ts);
  const weekday = (new Date(day).getDay() + 6) % 7; // Monday = 0
  return addDays(day, -weekday);
}

export type RangePreset = 'week' | '7d' | '30d' | '90d' | 'custom';

export interface DateRange {
  /** Inclusive local day start. */
  from: number;
  /** Exclusive: the start of the day after the last day. */
  to: number;
  days: number[];
}

export function rangeFromDays(fromDay: number, toDayInclusive: number): DateRange {
  const from = startOfDay(Math.min(fromDay, toDayInclusive));
  const last = startOfDay(Math.max(fromDay, toDayInclusive));
  const days: number[] = [];
  for (let d = from; d <= last && days.length < 3700; d = addDays(d, 1)) days.push(d);
  return { from, to: addDays(last, 1), days };
}

export function resolveRange(preset: Exclude<RangePreset, 'custom'>, now: number): DateRange {
  const today = startOfDay(now);
  switch (preset) {
    case 'week': {
      const monday = startOfWeek(now);
      return rangeFromDays(monday, addDays(monday, 6));
    }
    case '7d':
      return rangeFromDays(addDays(today, -6), today);
    case '30d':
      return rangeFromDays(addDays(today, -29), today);
    case '90d':
      return rangeFromDays(addDays(today, -89), today);
  }
}

function isFocus(s: FocusSession) {
  return sessionKind(s) === 'focus';
}

export function inRange(ts: number, range: DateRange) {
  return ts >= range.from && ts < range.to;
}

/** Focused seconds per day of the range. */
export function focusByDay(sessions: readonly FocusSession[], range: DateRange): number[] {
  const index = new Map(range.days.map((d, i) => [d, i]));
  const out = new Array<number>(range.days.length).fill(0);
  for (const s of sessions) {
    if (!isFocus(s) || !inRange(s.endedAt, range)) continue;
    const i = index.get(startOfDay(s.endedAt));
    if (i !== undefined) out[i]! += s.actualFocusedSeconds;
  }
  return out;
}

export interface Bucket {
  start: number;
  label: string;
  seconds: number;
}

/** Daily buckets for short ranges, Monday-based weekly buckets beyond 31 days. */
export function focusBuckets(sessions: readonly FocusSession[], range: DateRange, locale: string = APP_LOCALE): Bucket[] {
  const perDay = focusByDay(sessions, range);
  if (range.days.length <= 31) {
    const fmt = new Intl.DateTimeFormat(locale, range.days.length <= 7 ? { weekday: 'short' } : { day: 'numeric', month: 'short' });
    return range.days.map((d, i) => ({ start: d, label: fmt.format(d), seconds: perDay[i]! }));
  }
  const fmt = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' });
  const buckets: Bucket[] = [];
  range.days.forEach((d, i) => {
    const week = startOfWeek(d);
    const last = buckets[buckets.length - 1];
    if (last && last.start === week) last.seconds += perDay[i]!;
    else buckets.push({ start: week, label: fmt.format(Math.max(week, range.from)), seconds: perDay[i]! });
  });
  return buckets;
}

export interface MonthTotal {
  start: number;
  label: string;
  seconds: number;
}

/** Focus totals for the `months` calendar months ending with the month containing `endTs`. */
export function monthlyTotals(sessions: readonly FocusSession[], endTs: number, months = 6, locale: string = APP_LOCALE): MonthTotal[] {
  const end = new Date(endTs);
  const fmt = new Intl.DateTimeFormat(locale, { month: 'short' });
  const out: MonthTotal[] = [];
  for (let k = months - 1; k >= 0; k--) {
    const start = new Date(end.getFullYear(), end.getMonth() - k, 1).getTime();
    out.push({ start, label: fmt.format(start), seconds: 0 });
  }
  const after = new Date(end.getFullYear(), end.getMonth() + 1, 1).getTime();
  for (const s of sessions) {
    if (!isFocus(s) || s.endedAt < out[0]!.start || s.endedAt >= after) continue;
    for (let i = out.length - 1; i >= 0; i--) {
      if (s.endedAt >= out[i]!.start) {
        out[i]!.seconds += s.actualFocusedSeconds;
        break;
      }
    }
  }
  return out;
}

export interface HeatCell {
  day: number;
  seconds: number;
  /** 0 none · 1 <25% of goal · 2 <50% · 3 <100% · 4 goal met. */
  level: 0 | 1 | 2 | 3 | 4;
  future: boolean;
}

/** Contribution grid: `weeks` columns × 7 rows (Mon..Sun), ending with the week containing `endTs`. */
export function heatmap(sessions: readonly FocusSession[], endTs: number, goalMinutes: number, weeks = 18, now = Date.now()): HeatCell[][] {
  const lastMonday = startOfWeek(endTs);
  const firstMonday = addDays(lastMonday, -(weeks - 1) * 7);
  const range = rangeFromDays(firstMonday, addDays(lastMonday, 6));
  const perDay = focusByDay(sessions, range);
  const goal = Math.max(60, goalMinutes * 60);
  const today = startOfDay(now);
  const columns: HeatCell[][] = [];
  range.days.forEach((day, i) => {
    const seconds = perDay[i]!;
    const ratio = seconds / goal;
    const level = (seconds <= 0 ? 0 : ratio < 0.25 ? 1 : ratio < 0.5 ? 2 : ratio < 1 ? 3 : 4) as HeatCell['level'];
    const col = Math.floor(i / 7);
    (columns[col] ??= []).push({ day, seconds, level, future: day > today });
  });
  return columns;
}

export interface InsightsSummary {
  focusedSeconds: number;
  completed: number;
  partial: number;
  breaks: number;
  activeDays: number;
  averagePerActiveDay: number;
  bestDay: { day: number; seconds: number } | null;
  goalDays: number;
  thoughtsCreated: number;
  favorites: number;
  linked: number;
  categories: Array<{ id: ThoughtCategory | null; count: number }>;
}

export function summarize(
  sessions: readonly FocusSession[],
  thoughts: readonly Thought[],
  range: DateRange,
  goalMinutes: number,
): InsightsSummary {
  const perDay = focusByDay(sessions, range);
  let completed = 0;
  let partial = 0;
  let breaks = 0;
  for (const s of sessions) {
    if (!inRange(s.endedAt, range)) continue;
    if (!isFocus(s)) breaks++;
    else if (s.status === 'completed') completed++;
    else partial++;
  }
  const focusedSeconds = perDay.reduce((a, b) => a + b, 0);
  const activeDays = perDay.filter((s) => s > 0).length;
  let bestDay: InsightsSummary['bestDay'] = null;
  perDay.forEach((seconds, i) => {
    if (seconds > 0 && (!bestDay || seconds > bestDay.seconds)) bestDay = { day: range.days[i]!, seconds };
  });
  const goalSeconds = goalMinutes * 60;
  const counts = new Map<ThoughtCategory | null, number>();
  let thoughtsCreated = 0;
  let favorites = 0;
  let linked = 0;
  for (const t of thoughts) {
    if (!inRange(t.createdAt, range)) continue;
    thoughtsCreated++;
    if (t.favorite) favorites++;
    if (t.links?.length) linked++;
    counts.set(t.category, (counts.get(t.category) ?? 0) + 1);
  }
  const categories = (['idea', 'task', 'feeling', 'note', null] as const)
    .map((id) => ({ id, count: counts.get(id) ?? 0 }))
    .filter((c) => c.count > 0)
    .sort((a, b) => b.count - a.count);
  return {
    focusedSeconds,
    completed,
    partial,
    breaks,
    activeDays,
    averagePerActiveDay: activeDays ? focusedSeconds / activeDays : 0,
    bestDay,
    goalDays: perDay.filter((s) => s >= goalSeconds && goalSeconds > 0).length,
    thoughtsCreated,
    favorites,
    linked,
    categories,
  };
}

/** Thoughts created per bucket (same bucketing as focus). */
export function thoughtBuckets(thoughts: readonly Thought[], range: DateRange, locale: string = APP_LOCALE): Array<{ start: number; label: string; count: number }> {
  const fake: FocusSession[] = [];
  for (const t of thoughts) {
    if (!inRange(t.createdAt, range)) continue;
    // Reuse the focus bucketing with one "second" per thought.
    fake.push({ id: t.id, plannedDurationSeconds: 60, actualFocusedSeconds: 1, startedAt: t.createdAt, endedAt: t.createdAt, status: 'completed' });
  }
  return focusBuckets(fake, range, locale).map((b) => ({ start: b.start, label: b.label, count: b.seconds }));
}

/** Consecutive days, ending today (or yesterday if today has no focus yet), that met the goal. */
export function goalStreak(sessions: readonly FocusSession[], goalMinutes: number, now = Date.now()): number {
  const goal = goalMinutes * 60;
  if (goal <= 0) return 0;
  const today = startOfDay(now);
  const range = rangeFromDays(addDays(today, -365), today);
  const perDay = focusByDay(sessions, range);
  let i = perDay.length - 1;
  if (perDay[i]! < goal) i--;
  let streak = 0;
  for (; i >= 0 && perDay[i]! >= goal; i--) streak++;
  return streak;
}

export function formatHoursMinutes(seconds: number): string {
  const total = Math.floor(seconds / 60);
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h === 0) return `${m}m`;
  return m ? `${h}h ${m}m` : `${h}h`;
}
