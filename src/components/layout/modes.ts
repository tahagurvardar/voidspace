import { BarChart3, Focus, Home, Sparkles, Telescope, type LucideIcon } from 'lucide-react';
import type { AppMode } from '@/types';

export interface ModeInfo {
  id: AppMode;
  label: string;
  /** Document title suffix and the accessible description of the destination. */
  summary: string;
  icon: LucideIcon;
  shortcut: string;
}

export const MODES: Record<AppMode, ModeInfo> = {
  home: { id: 'home', label: 'Home', summary: 'Write down what is on your mind.', icon: Home, shortcut: '1' },
  galaxy: { id: 'galaxy', label: 'Galaxy', summary: 'Every saved thought as a star.', icon: Telescope, shortcut: '2' },
  focus: { id: 'focus', label: 'Focus', summary: 'Timed focus sessions and breaks.', icon: Focus, shortcut: '3' },
  insights: { id: 'insights', label: 'Insights', summary: 'Your focus and thinking rhythm.', icon: BarChart3, shortcut: '4' },
  explore: { id: 'explore', label: 'Explore', summary: 'Two small playgrounds for a creative break.', icon: Sparkles, shortcut: '5' },
};

/** The persistent navigation. Explore stays one click away from Home and in Settings → Keyboard. */
export const NAV_MODES: readonly AppMode[] = ['home', 'galaxy', 'focus', 'insights'];

export const SHORTCUTS: Record<string, AppMode> = { '1': 'home', '2': 'galaxy', '3': 'focus', '4': 'insights', '5': 'explore' };

/** V2 links keep working: #clear opened the writing screen (now Home), #archive the archive (now Galaxy). */
const LEGACY_HASHES: Record<string, AppMode> = { clear: 'home', archive: 'galaxy' };

export function modeFromHash(hash: string): AppMode {
  const h = hash.replace(/^#/, '');
  if (h === 'galaxy' || h === 'focus' || h === 'insights' || h === 'explore') return h;
  return LEGACY_HASHES[h] ?? 'home';
}

export function hashForMode(mode: AppMode): string {
  return mode === 'home' ? '' : `#${mode}`;
}
