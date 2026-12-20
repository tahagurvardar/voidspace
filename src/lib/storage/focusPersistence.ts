import { liveQuery } from 'dexie';
import { DEFAULT_PREFERENCES, type FocusSession } from '@/types';
import * as machine from '@/features/focus/timerMachine';
import { clearFocusSnapshot, loadFocusSnapshot } from '@/features/focus/snapshotStorage';
import { getDb, type FocusStateRecord, type VoidspaceDB } from './db';
import { guard } from './errors';
import { insertSessionOnce } from './focusSessionsRepository';

export interface FocusMutation {
  row: FocusStateRecord;
  record?: FocusSession;
  stale?: boolean;
  warning?: string;
}

export function idleFocusRecord(previous?: FocusStateRecord): FocusStateRecord {
  return {
    key: 'focus',
    timer: machine.createIdle(DEFAULT_PREFERENCES.defaultFocusDuration * 60),
    revision: previous ? previous.revision + 1 : 0,
    commandRevision: previous ? previous.commandRevision + 1 : 0,
    generation: previous ? previous.generation + 1 : 1,
  };
}

// A user can explicitly import history containing an active session ID. Do
// not overwrite an existing terminal record, and do not claim a conflicting
// completion was saved. Exact retries are harmless.
async function resolveTransition(db: VoidspaceDB, transition: machine.Transition) {
  if (!transition.record) return { timer: transition.state };
  const record = transition.record;
  if (await insertSessionOnce(db, record)) return { timer: transition.state, record };
  const existing = await db.focusSessions.get(record.id);
  const identical = existing && (Object.keys(record) as Array<keyof FocusSession>).every((key) => record[key] === existing[key]);
  return identical ? { timer: transition.state } : {
    timer: machine.createIdle(transition.state.plannedSeconds, machine.kindOf(transition.state)),
    warning: 'A different terminal record already exists for this session. Existing history was preserved.',
  };
}

export function createFocusPersistence(database: () => VoidspaceDB = getDb) {
  return {
    async initialize(defaultMinutes: number, now: number): Promise<FocusMutation> {
      const db = database();
      const result = await guard(() => db.transaction('rw', db.focusState, db.focusSessions, async () => {
        const current = await db.focusState.get('focus');
        // Completed v2 records were already committed atomically. Never recreate
        // a session that the user subsequently removed from history.
        const saved = current?.timer ?? loadFocusSnapshot() ?? machine.createIdle(defaultMinutes * 60);
        const transition = current && saved.status !== 'running'
          ? { state: saved }
          : machine.recoverTimer(saved, now);
        const resolved = await resolveTransition(db, transition);
        const row: FocusStateRecord = {
          key: 'focus', timer: resolved.timer,
          revision: (current?.revision ?? -1) + 1,
          commandRevision: (current?.commandRevision ?? 0) + (current && resolved.timer.status !== saved.status ? 1 : 0),
          generation: current?.generation ?? 0,
        };
        await db.focusState.put(row);
        return { row, record: resolved.record, warning: resolved.warning };
      }));
      // Clear only after the DB transaction commits. Another tab will see the
      // canonical row and won't migrate the old snapshot a second time.
      clearFocusSnapshot();
      return result;
    },

    async mutate(
      expected: FocusStateRecord,
      transition: (timer: machine.TimerState) => machine.Transition,
      heartbeat = false,
    ): Promise<FocusMutation> {
      const db = database();
      return guard(() => db.transaction('rw', db.focusState, db.focusSessions, async () => {
        const current = await db.focusState.get('focus');
        if (!current) throw new Error('Focus state is not initialized.');
        // Check intent, not just the wall time. Heartbeats don't invalidate
        // user commands, but another command or deletion always does.
        if (current.generation !== expected.generation || current.commandRevision !== expected.commandRevision) {
          return { row: current, stale: true };
        }
        const next = transition(current.timer);
        if (next.state === current.timer && !next.record) return { row: current };
        const resolved = await resolveTransition(db, next);
        const row = {
          ...current, timer: resolved.timer, revision: current.revision + 1,
          commandRevision: current.commandRevision + (heartbeat ? 0 : 1),
        };
        await db.focusState.put(row);
        return { row, record: resolved.record, warning: resolved.warning };
      }));
    },

    subscribe(next: (row: FocusStateRecord) => void, error: (error: unknown) => void) {
      const subscription = liveQuery(() => database().focusState.get('focus')).subscribe({
        next: (row) => { if (row) next(row); }, error,
      });
      return () => subscription.unsubscribe();
    },
  };
}

export type FocusPersistence = ReturnType<typeof createFocusPersistence>;
export const focusPersistence = createFocusPersistence();
