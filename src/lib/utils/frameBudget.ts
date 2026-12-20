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
