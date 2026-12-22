import { z } from 'zod';
import { focusSessionSchema, idSchema, FOCUS_MAX_MINUTES, FOCUS_MIN_MINUTES } from '@/lib/validation/schemas';
import type { TimerState } from './timerMachine';

/**
 * Legacy v1 timer snapshot, read only for migration to IndexedDB v2.
 * Do not use localStorage as the authoritative live timer.
 */
export const FOCUS_SNAPSHOT_KEY = 'voidspace.focus.v1';

const planned = z
  .number()
  .int()
  .min(FOCUS_MIN_MINUTES * 60)
  .max(FOCUS_MAX_MINUTES * 60);
const ts = z.number().int().min(Date.UTC(2000, 0, 1)).max(8_640_000_000_000_000).refine((v) => v <= Date.now() + 2 * 86_400_000);

const snapshotSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('idle'), plannedSeconds: planned }),
  z.object({
    status: z.literal('running'),
    sessionId: idSchema,
    plannedSeconds: planned,
    startedAt: ts,
    segmentStartedAt: ts,
    accumulatedMs: z.number().int().nonnegative(),
    lastSeenAt: ts,
  }),
  z.object({
    status: z.literal('paused'),
    sessionId: idSchema,
    plannedSeconds: planned,
    startedAt: ts,
    accumulatedMs: z.number().int().nonnegative(),
    pausedAt: ts,
    lastSeenAt: ts,
  }),
  z.object({ status: z.literal('completed'), plannedSeconds: planned, session: focusSessionSchema }),
]).refine((s) => {
  if (s.status === 'running' || s.status === 'paused') {
    const segment = s.status === 'running' ? s.segmentStartedAt : s.pausedAt;
    return s.startedAt <= segment && segment <= s.lastSeenAt &&
      s.accumulatedMs < s.plannedSeconds * 1000 && s.accumulatedMs <= segment - s.startedAt;
  }
  return s.status !== 'completed' || (s.session.status === 'completed' && s.plannedSeconds === s.session.plannedDurationSeconds);
});

function storage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null; // Access can throw when storage is disabled.
  }
}

export function parseFocusSnapshot(raw: string | null): TimerState | null {
  if (!raw) return null;
  try {
    const parsed = snapshotSchema.safeParse(JSON.parse(raw));
    return parsed.success ? (parsed.data as TimerState) : null;
  } catch {
    return null;
  }
}

export function loadFocusSnapshot(): TimerState | null {
  try {
    return parseFocusSnapshot(storage()?.getItem(FOCUS_SNAPSHOT_KEY) ?? null);
  } catch {
    return null;
  }
}

export function clearFocusSnapshot(): void {
  try {
    storage()?.removeItem(FOCUS_SNAPSHOT_KEY);
  } catch {
    /* ignore */
  }
}
