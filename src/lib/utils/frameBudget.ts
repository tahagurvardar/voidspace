import type { AppMode, GraphicsQuality } from '@/types';

/** Explicit budgets keep decorative animations from monopolising low-end GPUs.
 * High remains available for users who prefer visual fluidity.
 */
export function coreFrameRate(quality: GraphicsQuality, mode: AppMode, focusing: boolean): number {
  if (quality === 'static') return 0;
  const high = quality === 'high';
  if (mode === 'focus' && focusing) return high ? 30 : 15;
  if (mode === 'explore') return high ? 30 : 20;
  return high ? 60 : quality === 'low' ? 24 : 30;
}

export function canvasFrameRate(quality: GraphicsQuality, reducedMotion: boolean): number {
  if (reducedMotion) return 20;
  return quality === 'high' ? 60 : quality === 'auto' ? 40 : 30;
}

export function canvasDpr(quality: GraphicsQuality, max: number): number {
  return quality === 'high' ? max : quality === 'auto' ? Math.min(max, 1.25) : 1;
}

/** Deadline-based gate. No catch-up bursts after a stalled or hidden tab.
 * The tolerance compensates for browser refresh timestamp rounding.
 */
export class FrameBudget {
  private next: number | null = null;
  private rate = 0;
  private last: number | null = null;

  reset() {
    this.next = null;
    this.last = null;
    this.rate = 0;
  }

  step(now: number, fps: number): number | null {
    if (!Number.isFinite(now) || !Number.isFinite(fps) || fps <= 0) return null;
    const interval = 1000 / fps;
    if (this.rate !== fps || this.next === null) {
      this.rate = fps;
      this.next = now;
      this.last = null;
    }
    if (now < this.next - 0.75) return null;
    const dt = this.last === null ? 1 / fps : Math.min(0.1, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    this.next += interval;
    if (this.next <= now) this.next = now + interval;
    return dt;
  }
}
