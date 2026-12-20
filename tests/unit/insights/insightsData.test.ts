import { describe, expect, it } from 'vitest';
import type { FocusSession, Thought } from '@/types';
import {
  addDays,
  focusBuckets,
  focusByDay,
  formatHoursMinutes,
  goalStreak,
  heatmap,
  monthlyTotals,
  rangeFromDays,
  resolveRange,
  startOfDay,
  startOfWeek,
  summarize,
  thoughtBuckets,
} from '@/features/insights/insightsData';

// Wednesday 14 Oct 2026, 15:00 local time.
const NOW = new Date(2026, 9, 14, 15, 0, 0).getTime();
const at = (daysAgo: number, hour = 10) => {
  const d = new Date(NOW);
  d.setDate(d.getDate() - daysAgo);
  d.setHours(hour, 0, 0, 0);
  return d.getTime();
};
let seq = 0;
const session = (daysAgo: number, seconds: number, extra: Partial<FocusSession> = {}): FocusSession => ({
  id: `s${++seq}`,
  plannedDurationSeconds: Math.max(60, seconds),
  actualFocusedSeconds: seconds,
  startedAt: at(daysAgo) - seconds * 1000,
  endedAt: at(daysAgo),
  status: 'completed',
  ...extra,
});
const thought = (daysAgo: number, category: Thought['category'], extra: Partial<Thought> = {}): Thought => ({
  id: `t${++seq}`,
  content: 'x',
  category,
  createdAt: at(daysAgo),
  updatedAt: at(daysAgo),
  ...extra,
});

describe('date ranges', () => {
  it('"This week" runs Monday to Sunday', () => {
    const r = resolveRange('week', NOW);
    expect(r.days).toHaveLength(7);
    expect(new Date(r.days[0]!).getDay()).toBe(1);
    expect(r.from).toBe(startOfWeek(NOW));
  });

  it('rolling ranges end today and have the right length', () => {
    expect(resolveRange('7d', NOW).days).toHaveLength(7);
    expect(resolveRange('30d', NOW).days.at(-1)).toBe(startOfDay(NOW));
    expect(resolveRange('90d', NOW).days).toHaveLength(90);
  });

  it('custom ranges are normalised and calendar arithmetic is DST-safe', () => {
    const r = rangeFromDays(at(0), at(3));
    expect(r.days).toHaveLength(4);
    for (let i = 1; i < 400; i++) expect(new Date(addDays(startOfDay(NOW), i)).getHours()).toBe(0);
  });
});

describe('focus aggregation', () => {
  it('counts focused seconds per day by end time and ignores breaks', () => {
    const r = resolveRange('7d', NOW);
    const data = [
      session(0, 1500),
      session(0, 600, { status: 'canceled', plannedDurationSeconds: 1500 }),
      session(0, 300, { kind: 'short-break' }),
      session(2, 3000),
      session(10, 9999),
    ];
    const perDay = focusByDay(data, r);
    expect(perDay.at(-1)).toBe(2100);
    expect(perDay.at(-3)).toBe(3000);
    expect(perDay.reduce((a, b) => a + b, 0)).toBe(5100);
  });

  it('switches from daily to weekly buckets beyond a month', () => {
    expect(focusBuckets([], resolveRange('30d', NOW))).toHaveLength(30);
    const weekly = focusBuckets([session(0, 60), session(40, 120)], resolveRange('90d', NOW));
    expect(weekly.length).toBeGreaterThanOrEqual(13);
    expect(weekly.length).toBeLessThanOrEqual(14);
    expect(weekly.reduce((a, b) => a + b.seconds, 0)).toBe(180);
  });

  it('monthly totals cover six calendar months', () => {
    const months = monthlyTotals([session(0, 600), session(35, 1200), session(400, 50)], NOW);
    expect(months).toHaveLength(6);
    expect(months.at(-1)!.seconds).toBe(600);
    expect(months.reduce((a, m) => a + m.seconds, 0)).toBe(1800);
  });

  it('the heatmap is 18 Monday-first weeks with goal-relative levels and no future intensity', () => {
    const cols = heatmap([session(0, 120 * 60), session(1, 20 * 60), session(2, 1)], NOW, 120, 18, NOW);
    expect(cols).toHaveLength(18);
    expect(cols.every((c) => c.length === 7)).toBe(true);
    const cells = cols.flat();
    const today = cells.find((c) => c.day === startOfDay(NOW))!;
    expect(today.level).toBe(4);
    expect(cells.find((c) => c.day === addDays(startOfDay(NOW), -1))!.level).toBe(1);
    expect(cells.filter((c) => c.future).every((c) => c.seconds === 0)).toBe(true);
    expect(new Date(cells[0]!.day).getDay()).toBe(1);
  });

  it('summarises completed, partial, breaks, goal days and best day', () => {
    const r = resolveRange('7d', NOW);
    const sum = summarize(
      [session(0, 7200), session(1, 600, { status: 'interrupted', plannedDurationSeconds: 1500 }), session(1, 300, { kind: 'long-break' })],
      [thought(0, 'idea', { favorite: true }), thought(1, 'idea', { links: ['q'] }), thought(2, null), thought(30, 'task')],
      r,
      120,
    );
    expect(sum).toMatchObject({ focusedSeconds: 7800, completed: 1, partial: 1, breaks: 1, activeDays: 2, goalDays: 1, thoughtsCreated: 3, favorites: 1, linked: 1 });
    expect(sum.bestDay).toEqual({ day: startOfDay(NOW), seconds: 7200 });
    expect(sum.categories).toEqual([
      { id: 'idea', count: 2 },
      { id: null, count: 1 },
    ]);
  });

  it('empty history produces zeros, not invented values', () => {
    const sum = summarize([], [], resolveRange('30d', NOW), 120);
    expect(sum).toMatchObject({ focusedSeconds: 0, activeDays: 0, averagePerActiveDay: 0, bestDay: null, thoughtsCreated: 0 });
    expect(goalStreak([], 120, NOW)).toBe(0);
  });

  it('thought activity is bucketed like focus', () => {
    const b = thoughtBuckets([thought(0, null), thought(0, 'idea'), thought(3, 'note')], resolveRange('7d', NOW));
    expect(b.at(-1)!.count).toBe(2);
    expect(b.reduce((a, x) => a + x.count, 0)).toBe(3);
  });

  it('the streak counts consecutive goal days and tolerates an unfinished today', () => {
    const data = [session(1, 7200), session(2, 7200), session(3, 7200), session(5, 7200)];
    expect(goalStreak(data, 120, NOW)).toBe(3);
    expect(goalStreak([...data, session(0, 7200)], 120, NOW)).toBe(4);
  });

  it('formats durations compactly', () => {
    expect(formatHoursMinutes(0)).toBe('0m');
    expect(formatHoursMinutes(35 * 60)).toBe('35m');
    expect(formatHoursMinutes(3600)).toBe('1h');
    expect(formatHoursMinutes(4 * 3600 + 20 * 60)).toBe('4h 20m');
  });
});
