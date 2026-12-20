import { beforeEach, describe, expect, it } from 'vitest';
import { freshDb } from '../helpers';
import type { VoidspaceDB } from '@/lib/storage/db';
import { createPreferencesRepository } from '@/lib/storage/preferencesRepository';
import { createFocusSessionsRepository } from '@/lib/storage/focusSessionsRepository';
import { exportBackup, parseBackup, deleteAllData, MAX_BACKUP_BYTES, planImport, applyImport } from '@/lib/storage/backup';
import type { FocusSession } from '@/types';
let db: VoidspaceDB;
beforeEach(async () => { db = await freshDb(); });

describe('Phase 1 data integrity regressions', () => {
  it('two stale settings snapshots must not erase independent settings updates', async () => {
    const a = createPreferencesRepository(() => db);
    const b = createPreferencesRepository(() => db);
    await Promise.all([a.patch({ soundEnabled: true }), b.patch({ volume: 0.13 })]);
    expect(await a.load()).toMatchObject({ soundEnabled: true, volume: 0.13 });
  });
  it('a conflicting terminal record must not silently overwrite a completed record', async () => {
    const repo = createFocusSessionsRepository(() => db);
    const completed: FocusSession = { id: 'same-id', status: 'completed', plannedDurationSeconds: 60, actualFocusedSeconds: 60, startedAt: 1760000000000, endedAt: 1760000060000 };
    await repo.record(completed);
    expect(await repo.record({ ...completed, status: 'canceled', actualFocusedSeconds: 30, endedAt: 1760000030000 })).toBe(false);
    expect(await db.focusSessions.get(completed.id)).toEqual(completed);
  });
  it('pre-delete settings intent cannot recreate deleted preferences', async () => {
    const r = createPreferencesRepository(() => db);
    const { generation } = await r.read();
    await deleteAllData(db);
    await expect(r.patch({ volume: 0.1 }, generation)).rejects.toThrow(/deleted in another tab/);
    expect(await db.preferences.count()).toBe(0);
  });
  it('a pre-delete import preview is invalidated by deletion', async () => {
    await db.thoughts.add({ id: 'old', content: 'Old thought', category: null, createdAt: 1760000000000, updatedAt: 1760000000000 });
    const plan = await planImport(await exportBackup(db), db);
    await deleteAllData(db);
    await expect(applyImport(plan.backup, { strategy: 'replace', includePreferences: true, expectedGeneration: plan.generation }, db)).rejects.toThrow(/deleted after this preview/);
    expect(await db.thoughts.count()).toBe(0);
  });
  it('the app must be able to import its own valid exported backup', async () => {
    await db.thoughts.bulkAdd(Array.from({ length: 2700 }, (_, i) => ({
      id: 'a'+i, content: 'x'.repeat(2000), category: null,
      createdAt: 1760000000000, updatedAt: 1760000000000,
    })));
    const exported = await exportBackup(db);
    expect(() => parseBackup(JSON.stringify(exported))).not.toThrow();
  }, 30_000);
  it('refuses an unrestorable export instead of silently generating one', async () => {
    await db.thoughts.bulkAdd(Array.from({ length: Math.ceil(MAX_BACKUP_BYTES / 6000) }, (_, i) => ({
      id: 'oversize'+i, content: '界'.repeat(2000), category: null,
      createdAt: 1760000000000, updatedAt: 1760000000000,
    })));
    await expect(exportBackup(db)).rejects.toThrow(/larger than/);
    expect(await db.thoughts.count()).toBeGreaterThan(0);
  }, 30_000);
});
