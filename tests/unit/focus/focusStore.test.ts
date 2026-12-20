import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createFocusStore, defaultFocusDeps } from '@/features/focus/focusStore';
import { RECOVERY_GRACE_MS, remainingMs } from '@/features/focus/timerMachine';
import { createFocusPersistence } from '@/lib/storage/focusPersistence';
import type { VoidspaceDB } from '@/lib/storage/db';
import { freshDb } from '../../helpers';

const MIN = 60_000;
let db: VoidspaceDB;
beforeEach(async () => { db = await freshDb(); });

/** Real transaction semantics with fake IndexedDB and a deterministic clock. */
function setup() {
  let now = Date.UTC(2026, 9, 15, 10, 0, 0);
  const onComplete = vi.fn();
  const onError = vi.fn();
  const persistence = createFocusPersistence(() => db);
  const store = createFocusStore(defaultFocusDeps({
    now: () => now, createSessionId: () => 's1', persistence, onComplete, onError,
  }));
  const reload = (delay: number) => createFocusStore(defaultFocusDeps({
    now: () => now + delay, persistence,
  }));
  return {
    store, onComplete, onError, reload,
    advance: (ms: number) => { now += ms; },
    now: () => now,
    snapshot: async () => (await db.focusState.get('focus'))?.timer,
    records: () => db.focusSessions.toArray(),
  };
}

describe('focus store', () => {
  it('runs a full session: start → pause → resume → complete with an accurate record', async () => {
    const t = setup();
    await t.store.getState().hydrate(25);
    await t.store.getState().start();
    t.advance(10 * MIN);
    await t.store.getState().pause();
    t.advance(30 * MIN);
    await t.store.getState().resume();
    t.advance(14 * MIN);
    await t.store.getState().tick();
    expect(t.store.getState().timer.status).toBe('running');
    expect(remainingMs(t.store.getState().timer, t.now())).toBe(MIN);
    t.advance(MIN);
    await t.store.getState().tick();
    expect(t.store.getState().timer.status).toBe('completed');
    expect(await t.records()).toEqual([expect.objectContaining({
      status: 'completed', actualFocusedSeconds: 1500, plannedDurationSeconds: 1500,
    })]);
    expect(t.onComplete).toHaveBeenCalledTimes(1);
  });

  it('reset records a canceled session and never calls onComplete', async () => {
    const t = setup();
    await t.store.getState().hydrate(15);
    await t.store.getState().start();
    t.advance(4 * MIN);
    await t.store.getState().reset();
    expect(t.store.getState().timer).toEqual({ status: 'idle', plannedSeconds: 900 });
    expect(await t.records()).toEqual([expect.objectContaining({ status: 'canceled', actualFocusedSeconds: 240 })]);
    expect(t.onComplete).not.toHaveBeenCalled();
  });

  it('background tab: a single late tick completes at the exact planned end', async () => {
    const t = setup();
    await t.store.getState().hydrate(25);
    const startedAt = t.now();
    await t.store.getState().start();
    t.advance(37 * MIN);
    await t.store.getState().tick();
    const timer = t.store.getState().timer;
    expect(timer.status).toBe('completed');
    if (timer.status === 'completed') expect(timer.session.endedAt).toBe(startedAt + 25 * MIN);
  });

  it('persists every transition to the canonical timer', async () => {
    const t = setup();
    await t.store.getState().hydrate(50);
    await t.store.getState().start();
    expect((await t.snapshot())?.status).toBe('running');
    await t.store.getState().pause();
    expect((await t.snapshot())?.status).toBe('paused');
  });

  it('reload recovery: a running session survives a quick reload', async () => {
    const first = setup();
    await first.store.getState().hydrate(25);
    await first.store.getState().start();
    first.advance(5 * MIN);
    await first.store.getState().heartbeat();
    const reloaded = first.reload(3000);
    await reloaded.getState().hydrate(25);
    expect(reloaded.getState().timer.status).toBe('running');
    expect(remainingMs(reloaded.getState().timer, first.now() + 3000)).toBe(20 * MIN - 3000);
  });

  it('reload recovery: an abandoned session becomes interrupted with partial credit', async () => {
    const first = setup();
    await first.store.getState().hydrate(25);
    await first.store.getState().start();
    first.advance(6 * MIN);
    await first.store.getState().heartbeat();
    const reloaded = first.reload(RECOVERY_GRACE_MS + 60 * MIN);
    await reloaded.getState().hydrate(25);
    expect(reloaded.getState().timer.status).toBe('idle');
    expect(await first.records()).toEqual([expect.objectContaining({ status: 'interrupted', actualFocusedSeconds: 360 })]);
  });

  // Ported from PR #1 (snapshot-write warning) onto the IndexedDB v2 canonical timer.
  it.each(['start', 'heartbeat'] as const)('reports a timer write failure on %s once until storage recovers', async (failurePoint) => {
    let now = Date.UTC(2026, 9, 15, 10, 0, 0);
    let failing = false;
    const onError = vi.fn();
    const real = createFocusPersistence(() => db);
    const persistence: typeof real = {
      ...real,
      mutate: (...args) => (failing ? Promise.reject(new Error('Disk full')) : real.mutate(...args)),
    };
    const store = createFocusStore(defaultFocusDeps({ now: () => now, createSessionId: () => 's1', persistence, onError }));
    await store.getState().hydrate(25);
    if (failurePoint === 'start') failing = true;
    await store.getState().start();
    if (failurePoint === 'heartbeat') {
      expect(onError).not.toHaveBeenCalled();
      failing = true;
      now += MIN;
      await store.getState().heartbeat();
    }
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledWith('Disk full');

    // A persistent failure does not raise a new warning on every heartbeat or command.
    now += MIN;
    await store.getState().heartbeat();
    await store.getState().pause();
    expect(onError).toHaveBeenCalledTimes(1);
    // No optimistic transition: the last committed timer stays visible.
    expect(store.getState().timer.status).toBe(failurePoint === 'start' ? 'idle' : 'running');

    failing = false;
    await store.getState().pause();
    expect(store.getState().timer.status).toBe(failurePoint === 'start' ? 'idle' : 'paused');
    failing = true;
    await store.getState().reset();
    expect(onError).toHaveBeenCalledTimes(2);
  });

  it('a failed terminal write keeps the running timer intact, reports failure and retries', async () => {
    const t = setup();
    await t.store.getState().hydrate(5);
    await t.store.getState().start();
    const before = await t.snapshot();
    t.advance(5 * MIN);
    // Inject a failure after the transaction has begun.
    const fail = vi.fn(() => { throw new Error('Disk full'); });
    db.focusSessions.hook('creating', fail);
    await t.store.getState().tick();
    expect(t.onError).toHaveBeenCalledTimes(1);
    expect(t.onComplete).not.toHaveBeenCalled();
    expect(t.store.getState().timer).toEqual(before);
    expect(await t.snapshot()).toEqual(before);
    expect(await t.records()).toHaveLength(0);
    db.focusSessions.hook('creating').unsubscribe(fail);
    await t.store.getState().tick();
    expect(t.store.getState().timer.status).toBe('completed');
    expect(await t.records()).toHaveLength(1);
    expect(t.onComplete).toHaveBeenCalledTimes(1);
  });
});
