import Dexie from 'dexie';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDatabase, setDbForTesting, SCHEMA_VERSIONS, type VoidspaceDB } from '@/lib/storage/db';
import { createThoughtsRepository, thoughtEdges } from '@/lib/storage/thoughtsRepository';
import { applyImport, exportBackup, parseBackup, planImport, BACKUP_FORMAT_VERSION } from '@/lib/storage/backup';
import { normalizePreferences } from '@/lib/storage/preferencesRepository';
import { computeFocusStats } from '@/features/focus/stats';
import * as machine from '@/features/focus/timerMachine';
import { DEFAULT_PREFERENCES, MAX_THOUGHT_LINKS, type FocusSession, type Thought } from '@/types';
import { freshDb } from '../helpers';

/** Synthetic fixtures shaped exactly like VOIDSPACE 2.x records. */
const T0 = Date.UTC(2026, 5, 1, 9);
const v2Thoughts: Thought[] = [
  { id: 'v2-a', content: 'Explore softer light', category: 'idea', createdAt: T0, updatedAt: T0 },
  { id: 'v2-b', content: 'Book the library room', category: 'task', createdAt: T0 + 1000, updatedAt: T0 + 5000 },
  { id: 'v2-c', content: 'Uncategorised note', category: null, createdAt: T0 + 2000, updatedAt: T0 + 2000 },
];
const v2Session: FocusSession = {
  id: 'v2-s1', plannedDurationSeconds: 1500, actualFocusedSeconds: 1500,
  startedAt: T0, endedAt: T0 + 1_500_000, status: 'completed',
};

const names: string[] = [];
afterEach(async () => {
  setDbForTesting(null);
  for (const name of names.splice(0)) await Dexie.delete(name).catch(() => {});
});

/** Opens a database exactly as VOIDSPACE 2.x declared it (schema versions 1–2). */
async function openAsV2(name: string): Promise<Dexie> {
  const legacy = new Dexie(name);
  legacy.version(1).stores(SCHEMA_VERSIONS[1]);
  legacy.version(2).stores(SCHEMA_VERSIONS[2]);
  await legacy.open();
  return legacy;
}

describe('IndexedDB schema v2 → v3 upgrade', () => {
  it('keeps every V2 thought, session and preference byte-for-byte and adds the links index', async () => {
    const name = `v2-upgrade-${Math.random().toString(36).slice(2)}`;
    names.push(name);
    const legacy = await openAsV2(name);
    await legacy.table('thoughts').bulkAdd(v2Thoughts);
    await legacy.table('focusSessions').add(v2Session);
    await legacy.table('preferences').put({ key: 'preferences', ...DEFAULT_PREFERENCES, graphicsQuality: 'static', ambient: undefined });
    legacy.close();

    const db = createDatabase(name);
    await db.open();
    expect(db.verno).toBe(3);
    expect(await db.thoughts.orderBy('createdAt').toArray()).toEqual(v2Thoughts);
    expect(await db.focusSessions.toArray()).toEqual([v2Session]);
    // The new multi-entry index is queryable on upgraded data.
    expect(await db.thoughts.where('links').equals('v2-a').count()).toBe(0);
    // Legacy preference values are migrated when read, not rewritten destructively.
    const prefs = normalizePreferences(await db.preferences.get('preferences'));
    expect(prefs.graphicsQuality).toBe('reduced');
    expect(prefs.ambient).toEqual(DEFAULT_PREFERENCES.ambient);
    db.close();
  });
});

describe('legacy preference migration', () => {
  it.each([
    ['high', 'cinematic'],
    ['low', 'lite'],
    ['static', 'reduced'],
    ['auto', 'auto'],
    ['ultra', 'auto'],
  ])('maps graphicsQuality %s to %s', (stored, expected) => {
    expect(normalizePreferences({ graphicsQuality: stored }).graphicsQuality).toBe(expected);
  });

  it('fills V3 fields with defaults and drops invalid ones individually', () => {
    const prefs = normalizePreferences({ soundEnabled: true, dailyGoalMinutes: 3, shortBreakMinutes: 7, ambient: { rain: 1 } });
    expect(prefs.soundEnabled).toBe(true);
    expect(prefs.dailyGoalMinutes).toBe(DEFAULT_PREFERENCES.dailyGoalMinutes);
    expect(prefs.shortBreakMinutes).toBe(7);
    expect(prefs.ambient).toEqual(DEFAULT_PREFERENCES.ambient);
  });
});

describe('relationships and favourites', () => {
  let db: VoidspaceDB;
  const repo = () => createThoughtsRepository(() => db);
  beforeEach(async () => {
    db = await freshDb();
    await db.thoughts.bulkAdd(structuredClone(v2Thoughts));
  });

  it('links both sides atomically, idempotently, and never to itself', async () => {
    await repo().link('v2-a', 'v2-b');
    await repo().link('v2-b', 'v2-a');
    expect((await db.thoughts.get('v2-a'))?.links).toEqual(['v2-b']);
    expect((await db.thoughts.get('v2-b'))?.links).toEqual(['v2-a']);
    await expect(repo().link('v2-a', 'v2-a')).rejects.toThrow(/itself/);
    await expect(repo().link('v2-a', 'missing')).rejects.toThrow(/no longer exists/);
    // A failed link leaves no half-written state.
    expect((await db.thoughts.get('v2-a'))?.links).toEqual(['v2-b']);
  });

  it('caps links per thought', async () => {
    const many = Array.from({ length: MAX_THOUGHT_LINKS + 1 }, (_, i) => ({
      id: `n-${i}`, content: `n ${i}`, category: null, createdAt: T0, updatedAt: T0,
    }));
    await db.thoughts.bulkAdd(many);
    for (let i = 0; i < MAX_THOUGHT_LINKS; i++) await repo().link('v2-c', `n-${i}`);
    await expect(repo().link('v2-c', `n-${MAX_THOUGHT_LINKS}`)).rejects.toThrow(/up to/);
    expect((await db.thoughts.get(`n-${MAX_THOUGHT_LINKS}`))?.links).toBeUndefined();
  });

  it('unlinks from both sides, including a one-sided imported link', async () => {
    await repo().link('v2-a', 'v2-b');
    await db.thoughts.update('v2-c', { links: ['v2-a'] });
    await repo().unlink('v2-a', 'v2-b');
    await repo().unlink('v2-c', 'v2-a');
    for (const id of ['v2-a', 'v2-b', 'v2-c']) expect((await db.thoughts.get(id))?.links).toBeUndefined();
  });

  it('deleting a thought removes every relationship pointing at it', async () => {
    await repo().link('v2-a', 'v2-b');
    await repo().link('v2-c', 'v2-b');
    await repo().remove('v2-b');
    expect(await db.thoughts.get('v2-b')).toBeUndefined();
    expect((await db.thoughts.get('v2-a'))?.links).toBeUndefined();
    expect((await db.thoughts.get('v2-c'))?.links).toBeUndefined();
  });

  it('favourites do not count as edits', async () => {
    await repo().setFavorite('v2-b', true);
    expect(await db.thoughts.get('v2-b')).toMatchObject({ favorite: true, updatedAt: T0 + 5000 });
    await repo().setFavorite('v2-b', false);
    expect(await db.thoughts.get('v2-b')).not.toHaveProperty('favorite');
  });

  it('edges are undirected, deduplicated and ignore dangling links', () => {
    const edges = thoughtEdges([
      { ...v2Thoughts[0]!, links: ['v2-b', 'gone'] },
      { ...v2Thoughts[1]!, links: ['v2-a'] },
      v2Thoughts[2]!,
    ]);
    expect(edges).toEqual([['v2-a', 'v2-b']]);
  });
});

describe('backup format compatibility', () => {
  let db: VoidspaceDB;
  beforeEach(async () => {
    db = await freshDb();
  });

  const v1File = () =>
    JSON.stringify({
      app: 'voidspace', formatVersion: 1, exportedAt: '2026-06-02T00:00:00.000Z',
      data: { thoughts: v2Thoughts, focusSessions: [v2Session], preferences: { graphicsQuality: 'high', volume: 0.3 } },
    });

  it('imports a VOIDSPACE 2.x (format 1) backup, migrating legacy preference values', async () => {
    const backup = parseBackup(v1File());
    expect(backup.formatVersion).toBe(BACKUP_FORMAT_VERSION);
    const plan = await planImport(backup, db);
    expect(plan.thoughts.new).toBe(3);
    await applyImport(backup, { strategy: 'keep-newer', includePreferences: true }, db);
    expect(await db.thoughts.count()).toBe(3);
    const prefs = normalizePreferences(await db.preferences.get('preferences'));
    expect(prefs).toMatchObject({ graphicsQuality: 'cinematic', volume: 0.3 });
  });

  it('round-trips V3 fields and detects favourite/link changes as conflicts', async () => {
    await db.thoughts.bulkAdd([{ ...v2Thoughts[0]!, favorite: true, links: ['v2-b'] }, { ...v2Thoughts[1]!, links: ['v2-a'] }]);
    await db.focusSessions.add({ ...v2Session, id: 'brk', kind: 'short-break', plannedDurationSeconds: 300, actualFocusedSeconds: 300, endedAt: T0 + 300_000 });
    const exported = await exportBackup(db);
    expect(exported.formatVersion).toBe(2);
    const text = JSON.stringify(exported);
    const fresh = await freshDb();
    await applyImport(parseBackup(text), { strategy: 'keep-newer', includePreferences: false }, fresh);
    expect(await fresh.thoughts.get('v2-a')).toMatchObject({ favorite: true, links: ['v2-b'] });
    expect(await fresh.focusSessions.get('brk')).toMatchObject({ kind: 'short-break' });
    await fresh.thoughts.update('v2-a', { favorite: undefined });
    expect((await planImport(parseBackup(text), fresh)).thoughts.conflicting).toBe(1);
  });

  it('rejects self-links, duplicate links and unknown session kinds', () => {
    const bad = (thought: object, session: object = v2Session) =>
      JSON.stringify({ app: 'voidspace', formatVersion: 2, exportedAt: 'x', data: { thoughts: [thought], focusSessions: [session] } });
    expect(() => parseBackup(bad({ ...v2Thoughts[0], links: ['v2-a'] }))).toThrow(/links/i);
    expect(() => parseBackup(bad({ ...v2Thoughts[0], links: ['v2-b', 'v2-b'] }))).toThrow(/links/i);
    expect(() => parseBackup(bad(v2Thoughts[0]!, { ...v2Session, kind: 'focus' }))).toThrow(/invalid data/);
    expect(() => parseBackup(bad(v2Thoughts[0]!, { ...v2Session, kind: 'nap' }))).toThrow(/invalid data/);
  });
});

describe('break sessions', () => {
  it('run through the timer machine, keep their kind, and never count as focus', () => {
    const idle = machine.createIdle(300, 'short-break');
    const running = machine.start(idle, T0, 'b1').state;
    expect(machine.kindOf(running)).toBe('short-break');
    const paused = machine.pause(running, T0 + 60_000).state;
    const resumed = machine.resume(paused, T0 + 120_000).state;
    const done = machine.tick(resumed, T0 + 400_000);
    expect(done.record).toMatchObject({ kind: 'short-break', status: 'completed', plannedDurationSeconds: 300 });
    const canceled = machine.reset(machine.start(machine.createIdle(900, 'long-break'), T0, 'b2').state, T0 + 10_000);
    expect(canceled.record).toMatchObject({ kind: 'long-break', status: 'canceled' });
    expect(machine.kindOf(canceled.state)).toBe('long-break');

    const stats = computeFocusStats([v2Session, done.record!, canceled.record!], T0 + 1_000_000);
    expect(stats).toMatchObject({ completedCount: 1, canceledCount: 0, completedSeconds: 1500 });
  });

  it('focus records keep the exact V2 shape (no kind field)', () => {
    const t = machine.tick(machine.start(machine.createIdle(60), T0, 'f1').state, T0 + 61_000);
    expect(t.record).not.toHaveProperty('kind');
    expect(machine.createIdle(60)).toEqual({ status: 'idle', plannedSeconds: 60 });
  });
});
