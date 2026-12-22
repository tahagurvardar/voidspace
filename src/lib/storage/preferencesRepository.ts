import { DEFAULT_PREFERENCES, type Preferences } from '@/types';
import { partialPreferencesSchema } from '@/lib/validation/schemas';
import { getDb, type VoidspaceDB } from './db';
import { StorageError, guard } from './errors';

/**
 * Merges whatever valid fields are stored over the defaults.
 * Invalid fields are dropped individually instead of discarding everything.
 */
export function normalizePreferences(raw: unknown): Preferences {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_PREFERENCES };
  const result: Preferences = { ...DEFAULT_PREFERENCES };
  const shape = partialPreferencesSchema.shape;
  for (const key of Object.keys(shape) as Array<keyof Preferences>) {
    const parsed = shape[key].safeParse((raw as Record<string, unknown>)[key]);
    if (parsed.success && parsed.data !== undefined) {
      (result as unknown as Record<string, unknown>)[key] = parsed.data;
    }
  }
  return result;
}

export function createPreferencesRepository(db: () => VoidspaceDB = getDb) {
  return {
    async load(): Promise<Preferences> {
      const row = await guard(() => db().preferences.get('preferences'));
      return normalizePreferences(row);
    },

    async read() {
      const database = db();
      return guard(() => database.transaction('r', database.preferences, database.focusState, async () => ({
        prefs: normalizePreferences(await database.preferences.get('preferences')),
        generation: (await database.focusState.get('focus'))?.generation ?? 0,
      })));
    },

    // Persist explicit user intent, not a potentially stale complete snapshot.
    async patch(patch: Partial<Preferences>, expectedGeneration?: number): Promise<Preferences> {
      const valid = partialPreferencesSchema.safeParse(patch);
      if (!valid.success) throw new StorageError('validation', 'Invalid settings.');
      const database = db();
      return guard(() => database.transaction('rw', database.preferences, database.focusState, async () => {
        const generation = (await database.focusState.get('focus'))?.generation ?? 0;
        if (expectedGeneration !== undefined && expectedGeneration !== generation) {
          throw new StorageError('validation', 'Data was deleted in another tab. Please try again.');
        }
        const current = normalizePreferences(await database.preferences.get('preferences'));
        const next = normalizePreferences({ ...current, ...valid.data });
        await database.preferences.put({ key: 'preferences', ...next });
        return next;
      }));
    },

  };
}

export const preferencesRepository = createPreferencesRepository();
