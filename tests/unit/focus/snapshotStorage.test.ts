import { describe, expect, it, vi } from 'vitest';
import { FOCUS_SNAPSHOT_KEY, loadFocusSnapshot } from '@/features/focus/snapshotStorage';
import { createIdle } from '@/features/focus/timerMachine';

// The v1 localStorage snapshot is read only to migrate it into IndexedDB v2.
describe('legacy focus snapshot storage', () => {
  it('recovers a valid legacy timer', () => {
    window.localStorage.setItem(FOCUS_SNAPSHOT_KEY, JSON.stringify(createIdle(900)));
    expect(loadFocusSnapshot()).toEqual(createIdle(900));
  });

  it('returns no snapshot when reading storage throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('Storage blocked', 'SecurityError');
    });
    expect(loadFocusSnapshot()).toBeNull();
  });
});
