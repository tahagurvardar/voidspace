import { beforeEach, describe, it, expect, vi } from 'vitest';
import Dexie from 'dexie';
import { createFocusStore, defaultFocusDeps } from '@/features/focus/focusStore';
import { FOCUS_SNAPSHOT_KEY, parseFocusSnapshot } from '@/features/focus/snapshotStorage';
import { parseBackup, parseBackupFile, MAX_BACKUP_BYTES, deleteAllData } from '@/lib/storage/backup';
import { createFocusPersistence } from '@/lib/storage/focusPersistence';
import { createDatabase, SCHEMA_VERSIONS, type VoidspaceDB } from '@/lib/storage/db';
import { freshDb } from '../helpers';

let db: VoidspaceDB;
let clock: number;
beforeEach(async () => { db = await freshDb(); clock = 1760000000000; });
const make = (id: string, onError = vi.fn(), onComplete = vi.fn()) => createFocusStore(defaultFocusDeps({
  now: () => clock, createSessionId: () => id, onError, onComplete, persistence: createFocusPersistence(() => db),
}));

describe('Phase 1 timer regressions', () => {
  it('a stale heartbeat must not undo another tab pause', async () => {
    const a = make('a'), b = make('b');
    await a.getState().hydrate(25);
    await a.getState().start();
    await b.getState().hydrate(25);
    await a.getState().pause();
    await b.getState().heartbeat();
    expect((await db.focusState.get('focus'))?.timer).toMatchObject({ status: 'paused' });
    expect(b.getState().timer.status).toBe('paused');
  });

  it('a failed timer write is reported and never displayed as saved', async () => {
    const onError = vi.fn();
    const s = make('a', onError);
    await s.getState().hydrate(25);
    const fail = () => { throw new Error('Disk full'); };
    db.focusState.hook('updating', fail);
    await s.getState().start();
    expect(onError).toHaveBeenCalledTimes(1);
    expect(s.getState().timer.status).toBe('idle');
    expect((await db.focusState.get('focus'))?.timer.status).toBe('idle');
    db.focusState.hook('updating').unsubscribe(fail);
  });

  it('simultaneous starts claim only one canonical session', async () => {
    const a = make('a'), b = make('b');
    await Promise.all([a.getState().hydrate(1), b.getState().hydrate(1)]);
    await Promise.all([a.getState().start(), b.getState().start()]);
    const row = (await db.focusState.get('focus'))!;
    expect(row.timer.status).toBe('running');
    expect(a.getState().timer).toEqual(row.timer);
    expect(b.getState().timer).toEqual(row.timer);
  });

  it('concurrent completion is committed once and signals once', async () => {
    const chime = vi.fn(), a = make('a', vi.fn(), chime), b = make('b', vi.fn(), chime);
    await a.getState().hydrate(1);
    await a.getState().start();
    await b.getState().hydrate(1);
    clock += 60_000;
    await Promise.all([a.getState().tick(), b.getState().tick()]);
    expect(await db.focusSessions.count()).toBe(1);
    expect(chime).toHaveBeenCalledTimes(1);
    expect((await db.focusState.get('focus'))?.timer.status).toBe('completed');
  });

  it('a conflicting pre-existing history record does not become a false completion', async () => {
    const error = vi.fn(), chime = vi.fn(), a = make('a', error, chime);
    await a.getState().hydrate(1);
    await a.getState().start();
    await db.focusSessions.add({ id: 'a', status: 'canceled', plannedDurationSeconds: 60, actualFocusedSeconds: 10, startedAt: clock, endedAt: clock + 10000 });
    clock += 60_000;
    await a.getState().tick();
    expect(a.getState().timer.status).toBe('idle');
    expect((await db.focusSessions.get('a'))?.status).toBe('canceled');
    expect(error).toHaveBeenCalledWith(expect.stringMatching(/Existing history was preserved/));
    expect(chime).not.toHaveBeenCalled();
  });

  it('rejects inconsistent legacy snapshots', () => {
    const base = { status: 'running', sessionId: 'legacy', plannedSeconds: 1500, startedAt: clock, segmentStartedAt: clock, accumulatedMs: 0, lastSeenAt: clock };
    expect(parseFocusSnapshot(JSON.stringify(base))).not.toBeNull();
    expect(parseFocusSnapshot(JSON.stringify({ ...base, segmentStartedAt: clock - 1 }))).toBeNull();
    expect(parseFocusSnapshot(JSON.stringify({ ...base, accumulatedMs: 1500000 }))).toBeNull();
    expect(parseFocusSnapshot(JSON.stringify({ ...base, lastSeenAt: clock - 1 }))).toBeNull();
  });

  it('a failed timer write rolls back a newly inserted terminal record', async () => {
    const a = make('a');
    await a.getState().hydrate(1);
    await a.getState().start();
    clock += 60_000;
    const fail = () => { throw new Error('timer write failed'); };
    db.focusState.hook('updating', fail);
    await a.getState().tick();
    expect(await db.focusSessions.count()).toBe(0);
    expect((await db.focusState.get('focus'))?.timer.status).toBe('running');
    db.focusState.hook('updating').unsubscribe(fail);
    await a.getState().tick();
    expect(await db.focusSessions.count()).toBe(1);
  });

  it('delete all prevents stale tick, start, and localStorage migration from restoring data', async () => {
    const a = make('a'), b = make('b');
    await a.getState().hydrate(1);
    await a.getState().start();
    await b.getState().hydrate(1);
    const old = b.getState().timer;
    await deleteAllData(db);
    localStorage.setItem(FOCUS_SNAPSHOT_KEY, JSON.stringify(old));
    clock += 60_000;
    await Promise.all([a.getState().tick(), b.getState().reset()]);
    expect(await db.focusSessions.count()).toBe(0);
    expect((await db.focusState.get('focus'))?.timer.status).toBe('idle');
    const c = make('c');
    await c.getState().hydrate(1);
    expect(c.getState().timer.status).toBe('idle');
    expect(localStorage.getItem(FOCUS_SNAPSHOT_KEY)).toBeNull();
  });

  it('migrates a real v1 DB and legacy active snapshot without losing stored thoughts', async () => {
    const oldDb = new Dexie(db.name + '-old');
    oldDb.version(1).stores(SCHEMA_VERSIONS[1]);
    await oldDb.table('thoughts').add({ id: 'note', content: 'Keep me', category: null, createdAt: clock, updatedAt: clock });
    oldDb.close();
    const upgraded = createDatabase(oldDb.name);
    localStorage.setItem(FOCUS_SNAPSHOT_KEY, JSON.stringify({
      status: 'running', sessionId: 'legacy', plannedSeconds: 1500, startedAt: clock,
      segmentStartedAt: clock, accumulatedMs: 0, lastSeenAt: clock,
    }));
    try {
      await upgraded.open();
      const p = createFocusPersistence(() => upgraded);
      const { row } = await p.initialize(25, clock + 1000);
      expect(row.timer).toMatchObject({ status: 'running', sessionId: 'legacy' });
      expect(await upgraded.thoughts.get('note')).toMatchObject({ content: 'Keep me' });
      expect(localStorage.getItem(FOCUS_SNAPSHOT_KEY)).toBeNull();
    } finally { await upgraded.delete(); }
  });

  it('reload must not resurrect a deleted completed history record', async () => {
    const a = make('a');
    await a.getState().hydrate(1);
    await a.getState().start();
    clock += 60_000;
    await a.getState().tick();
    await db.focusSessions.delete('a');
    await make('b').getState().hydrate(1);
    expect(await db.focusSessions.count()).toBe(0);
  });

  it('backup admission measures UTF-8 bytes rather than JS code units', () => {
    const raw = JSON.stringify({
      app: 'voidspace', formatVersion: 1, exportedAt: new Date().toISOString(),
      data: { thoughts: [], focusSessions: [] },
      padding: '界'.repeat(Math.ceil(MAX_BACKUP_BYTES / 3)),
    });
    expect(new Blob([raw]).size).toBeGreaterThan(MAX_BACKUP_BYTES);
    expect(raw.length).toBeLessThan(MAX_BACKUP_BYTES);
    expect(() => parseBackup(raw)).toThrow(/larger than/);
  });

  it('rejects an oversized file before reading it', async () => {
    const read = vi.fn(async () => '');
    await expect(parseBackupFile({ size: MAX_BACKUP_BYTES + 1, text: read })).rejects.toThrow(/larger than/);
    expect(read).not.toHaveBeenCalled();
  });
});
