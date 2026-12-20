import { createStore } from 'zustand/vanilla';

/**
 * Non-React channel between the app and the sculpture renderer.
 * The WebGL scene reads this with `coreStore.getState()` inside its frame loop,
 * so signals and pointer movement never trigger React renders.
 */
export type CoreSignalKind = 'save' | 'release' | 'complete';

export interface CoreSignal {
  kind: CoreSignalKind;
  /** performance.now() timestamp when the signal fired. */
  at: number;
  /** Monotonic id, so repeated signals of the same kind are distinguishable. */
  seq: number;
}

export interface CoreState {
  signal: CoreSignal | null;
  /** True once the WebGL scene has drawn its first frame (the SVG fallback then fades out). */
  webglReady: boolean;
  /** Set when the WebGL scene crashed or lost its context; the fallback takes over for the session. */
  webglFailed: boolean;
  /** Normalised pointer position (-1..1) relative to the viewport. */
  pointer: { x: number; y: number };
  /** True while a focus session is running. */
  focusRunning: boolean;
}

let seq = 0;

export const coreStore = createStore<CoreState>()(() => ({
  signal: null,
  webglReady: false,
  webglFailed: false,
  pointer: { x: 0, y: 0 },
  focusRunning: false,
}));

export function emitCoreSignal(kind: CoreSignalKind): void {
  const at = typeof performance !== 'undefined' ? performance.now() : Date.now();
  coreStore.setState({ signal: { kind, at, seq: ++seq } });
}
