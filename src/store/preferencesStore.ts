import { create } from 'zustand';
import { DEFAULT_PREFERENCES, type Preferences } from '@/types';
import { preferencesRepository } from '@/lib/storage/preferencesRepository';
import { soundEngine } from '@/lib/audio/soundEngine';

interface PreferencesState {
  prefs: Preferences;
  generation: number;
  loaded: boolean;
  error: string | null;
  load: () => Promise<void>;
  update: (patch: Partial<Preferences>) => Promise<void>;
}

export const usePreferencesStore = create<PreferencesState>()((set, get) => {
  let readSequence = 0;
  const load = async () => {
    const sequence = ++readSequence;
    try {
      const { prefs, generation } = await preferencesRepository.read();
      if (sequence !== readSequence) return;
      set({ prefs, generation, loaded: true, error: null });
      soundEngine.configure(prefs);
    } catch (e) {
      if (sequence !== readSequence) return;
      set({ loaded: true, error: e instanceof Error ? e.message : 'Could not load settings.' });
    }
  };
  return {
    prefs: DEFAULT_PREFERENCES,
    generation: 0,
    loaded: false,
    error: null,
    load,
    update: async (patch) => {
      try {
        await preferencesRepository.patch(patch, get().generation);
        await load();
      } catch (e) {
        await load();
        set({ error: e instanceof Error ? e.message : 'Could not save settings.' });
        throw e;
      }
    },
  };
});
