import { createStore, type StoreApi } from 'zustand/vanilla';
import type { FocusKind, FocusSession } from '@/types';
import { createId } from '@/lib/utils/id';
import { focusMinutesSchema } from '@/lib/validation/schemas';
import type { FocusStateRecord } from '@/lib/storage/db';
import { focusPersistence, type FocusPersistence } from '@/lib/storage/focusPersistence';
import * as machine from './timerMachine';
import type { TimerState, Transition } from './timerMachine';

export interface FocusStoreDeps {
  now: () => number;
  createSessionId: () => string;
  persistence: FocusPersistence;
  onComplete: (session: FocusSession) => void;
  onError: (message: string) => void;
}

export interface FocusStoreState {
  timer: TimerState;
  row: FocusStateRecord | null;
  hydrated: boolean;
  hydrate: (defaultMinutes: number) => Promise<void>;
  start: () => Promise<void>;
  pause: () => Promise<void>;
  resume: () => Promise<void>;
  reset: () => Promise<void>;
  tick: () => Promise<void>;
  heartbeat: () => Promise<void>;
  dismiss: () => Promise<void>;
  setPlannedMinutes: (minutes: number, kind?: FocusKind) => Promise<void>;
  adopt: (row: FocusStateRecord) => void;
}

export type FocusStore = StoreApi<FocusStoreState>;

export function createFocusStore(deps: FocusStoreDeps): FocusStore {
  return createStore<FocusStoreState>()((set, get) => {
    let initializing: Promise<void> | null = null;
    let activeCommits = 0;
    let reportedError: string | null = null;
    const report = (e: unknown) => {
      const message = e instanceof Error ? e.message : 'Could not save the focus timer.';
      // Avoid a toast every five seconds during a persistent storage failure.
      if (message !== reportedError) deps.onError(message);
      reportedError = message;
    };
    const adopt = (row: FocusStateRecord) => {
      const current = get().row;
      if (!current || row.revision > current.revision) set({ row, timer: row.timer, hydrated: true });
    };
    const commit = async (transition: (state: TimerState) => Transition, background = false, heartbeat = false) => {
      const expected = get().row;
      if (!expected || (background && activeCommits)) return;
      activeCommits++;
      try {
        const result = await deps.persistence.mutate(expected, transition, heartbeat);
        adopt(result.row);
        reportedError = null;
        if (result.warning) deps.onError(result.warning);
        if (result.stale && !background) {
          deps.onError('The timer changed in another tab. Please try again.');
        }
        if (result.record?.status === 'completed' && result.row.timer.status === 'completed') {
          deps.onComplete(result.record);
        }
      } catch (e) {
        // No optimistic transition: the previously committed timer stays visible.
        report(e);
      } finally {
        activeCommits--;
      }
    };

    return {
      timer: machine.createIdle(25 * 60),
      row: null,
      hydrated: false,
      hydrate: (defaultMinutes) => {
        if (!initializing) {
          initializing = (async () => {
            try {
              const { row, record, warning } = await deps.persistence.initialize(defaultMinutes, deps.now());
              adopt(row);
              reportedError = null;
              if (warning) deps.onError(warning);
              if (record?.status === 'completed') deps.onComplete(record);
            } catch (e) {
              report(e);
            } finally {
              initializing = null;
            }
          })();
        }
        return initializing;
      },

      start: () => commit((s) => machine.start(s, deps.now(), deps.createSessionId())),
      pause: () => commit((s) => machine.pause(s, deps.now())),
      resume: () => commit((s) => machine.resume(s, deps.now())),
      reset: () => commit((s) => machine.reset(s, deps.now())),
      tick: async () => {
        const timer = get().timer;
        // No IndexedDB polling every second while the timer is far from completion.
        if (timer.status === 'running' && Math.max(deps.now(), timer.lastSeenAt) >= machine.endsAt(timer)) {
          await commit((s) => machine.tick(s, deps.now()), true);
        }
      },
      heartbeat: async () => {
        if (get().timer.status === 'running') {
          await commit((s) => ({ state: machine.heartbeat(s, deps.now()) }), true, true);
        }
      },
      dismiss: () => commit((s) => ({ state: s.status === 'completed' ? machine.createIdle(s.plannedSeconds) : s })),
      setPlannedMinutes: async (minutes, kind) => {
        const parsed = focusMinutesSchema.safeParse(minutes);
        if (!parsed.success) return;
        await commit((s) => ({ state: machine.setPlannedSeconds(s, parsed.data * 60, kind) }));
      },
      adopt,
    };
  });
}

export const defaultFocusDeps = (overrides: Partial<FocusStoreDeps> = {}): FocusStoreDeps => ({
  now: () => Date.now(),
  createSessionId: createId,
  persistence: focusPersistence,
  onComplete: () => {},
  onError: () => {},
  ...overrides,
});
