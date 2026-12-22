/**
 * Domain types shared across features.
 * All timestamps are epoch milliseconds (UTC) so they index and compare cheaply.
 */

export const THOUGHT_CATEGORIES = ['idea', 'task', 'feeling', 'note'] as const;
export type ThoughtCategory = (typeof THOUGHT_CATEGORIES)[number];

/** Upper bound on explicit relationships per thought; keeps the galaxy legible. */
export const MAX_THOUGHT_LINKS = 24;

export interface Thought {
  id: string;
  content: string;
  /** null means "uncategorised". */
  category: ThoughtCategory | null;
  createdAt: number;
  updatedAt: number;
  /** V3. Absent on records written by V2 (treated as false). */
  favorite?: boolean;
  /**
   * V3. IDs of thoughts the user explicitly related to this one. Relationships
   * are undirected: they are written to both thoughts, and readers treat a link
   * stored on either side as an edge. Absent on V2 records.
   */
  links?: string[];
}

export const FOCUS_SESSION_STATUSES = ['completed', 'canceled', 'interrupted'] as const;
/**
 * Status of a *finished* session record.
 * "paused" and "running" are live timer states and are never stored as records.
 */
export type FocusSessionStatus = (typeof FOCUS_SESSION_STATUSES)[number];

export const FOCUS_KINDS = ['focus', 'short-break', 'long-break'] as const;
export type FocusKind = (typeof FOCUS_KINDS)[number];

export interface FocusSession {
  id: string;
  plannedDurationSeconds: number;
  actualFocusedSeconds: number;
  startedAt: number;
  /** When the session ended — completion, cancellation, or the last moment it was known to be running. */
  endedAt: number;
  status: FocusSessionStatus;
  /** V3. Absent means a focus session (every V2 record). Breaks are never counted as focus time. */
  kind?: Exclude<FocusKind, 'focus'>;
}

export function sessionKind(session: Pick<FocusSession, 'kind'>): FocusKind {
  return session.kind ?? 'focus';
}

export const MOTION_PREFERENCES = ['system', 'reduce', 'full'] as const;
export type MotionPreference = (typeof MOTION_PREFERENCES)[number];

/**
 * V3 graphics tiers. V2 stored 'high' | 'low' | 'static'; those values are
 * migrated on read (see `LEGACY_GRAPHICS_QUALITY`).
 */
export const GRAPHICS_QUALITIES = ['auto', 'lite', 'standard', 'cinematic', 'reduced'] as const;
export type GraphicsQuality = (typeof GRAPHICS_QUALITIES)[number];

export const LEGACY_GRAPHICS_QUALITY: Readonly<Record<string, GraphicsQuality>> = {
  high: 'cinematic',
  low: 'lite',
  static: 'reduced',
};

export const AMBIENT_CHANNELS = ['rain', 'space', 'ocean', 'wind'] as const;
export type AmbientChannel = (typeof AMBIENT_CHANNELS)[number];

export interface AmbientChannelMix {
  enabled: boolean;
  /** 0..1 */
  volume: number;
}

export type AmbientMix = Record<AmbientChannel, AmbientChannelMix>;

export interface Preferences {
  soundEnabled: boolean;
  modeShortcutsEnabled: boolean;
  /** 0..1 */
  volume: number;
  motionPreference: MotionPreference;
  graphicsQuality: GraphicsQuality;
  /** Minutes. */
  defaultFocusDuration: number;
  /** Play a chime when a focus session completes (only audible when sound is enabled). */
  focusChime: boolean;
  /** V3. Minutes of completed focus per day the user aims for. */
  dailyGoalMinutes: number;
  /** V3. Break lengths in minutes. */
  shortBreakMinutes: number;
  longBreakMinutes: number;
  /** V3. Remembered ambient mix. Playback itself always starts from a user action. */
  ambient: AmbientMix;
}

export const DEFAULT_AMBIENT: AmbientMix = {
  rain: { enabled: true, volume: 0.5 },
  space: { enabled: false, volume: 0.4 },
  ocean: { enabled: false, volume: 0.45 },
  wind: { enabled: false, volume: 0.35 },
};

export const DEFAULT_PREFERENCES: Preferences = {
  soundEnabled: false,
  modeShortcutsEnabled: true,
  volume: 0.6,
  motionPreference: 'system',
  graphicsQuality: 'auto',
  defaultFocusDuration: 25,
  focusChime: true,
  dailyGoalMinutes: 120,
  shortBreakMinutes: 5,
  longBreakMinutes: 15,
  ambient: DEFAULT_AMBIENT,
};

export const APP_MODES = ['home', 'galaxy', 'focus', 'insights', 'explore'] as const;
export type AppMode = (typeof APP_MODES)[number];
