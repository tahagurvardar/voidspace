import type { GraphicsQuality } from '@/types';

/**
 * Rendering budgets for the home sculpture. Everything that scales cost lives
 * here so the trade-offs are visible in one place and unit-testable.
 *
 * - particles: knot particles allocated once (the GPU buffer size).
 * - startFraction: share of them drawn at first (drawRange); Auto adapts it.
 * - fps: frame-rate cap for the manual render loop.
 * - maxDpr: device-pixel-ratio cap (fill rate is the dominant GPU cost).
 * - glow: large faint sprites along the knot (a lightweight bloom substitute).
 * - strandSegments: line segments per ribbon strand (continuity at any particle budget).
 */
export interface SculptureProfile {
  tier: Exclude<GraphicsQuality, 'auto'>;
  adaptive: boolean;
  particles: number;
  startFraction: number;
  minFraction: number;
  fps: number;
  maxDpr: number;
  dust: number;
  orbitTrail: number;
  glow: number;
  strandSegments: number;
  /** Draw one frame and stop (reduced motion). */
  still: boolean;
}

export function sculptureProfile(quality: GraphicsQuality, reducedMotion: boolean, deviceDpr = 1): SculptureProfile {
  const dpr = Math.max(1, deviceDpr || 1);
  if (reducedMotion || quality === 'reduced') {
    return { tier: 'reduced', adaptive: false, particles: 16000, startFraction: 1, minFraction: 1, fps: 0, maxDpr: Math.min(dpr, 1.5), dust: 240, orbitTrail: 1, glow: 220, strandSegments: 240, still: true };
  }
  switch (quality) {
    case 'lite':
      return { tier: 'lite', adaptive: false, particles: 10000, startFraction: 1, minFraction: 1, fps: 30, maxDpr: 1, dust: 180, orbitTrail: 6, glow: 110, strandSegments: 150, still: false };
    case 'cinematic':
      return { tier: 'cinematic', adaptive: false, particles: 40000, startFraction: 1, minFraction: 1, fps: 60, maxDpr: Math.min(dpr, 2), dust: 560, orbitTrail: 18, glow: 320, strandSegments: 360, still: false };
    case 'standard':
      return { tier: 'standard', adaptive: false, particles: 22000, startFraction: 1, minFraction: 1, fps: 45, maxDpr: Math.min(dpr, 1.5), dust: 380, orbitTrail: 12, glow: 240, strandSegments: 280, still: false };
    case 'auto':
    default:
      // Conservative start: about 12k particles at 30 fps and DPR ≤ 1.25, then adapt.
      return { tier: 'standard', adaptive: true, particles: 22000, startFraction: 0.55, minFraction: 0.3, fps: 30, maxDpr: Math.min(dpr, 1.25), dust: 320, orbitTrail: 10, glow: 200, strandSegments: 240, still: false };
  }
}

/** Frame-rate cap for 2D canvases (Explore playgrounds, Galaxy). */
export function canvasFrameRate(quality: GraphicsQuality, reducedMotion: boolean): number {
  if (reducedMotion || quality === 'reduced') return 20;
  switch (quality) {
    case 'cinematic':
      return 60;
    case 'standard':
      return 45;
    case 'lite':
      return 30;
    default:
      return 40;
  }
}

export function canvasDpr(quality: GraphicsQuality, max: number): number {
  switch (quality) {
    case 'cinematic':
      return max;
    case 'standard':
      return Math.min(max, 1.5);
    case 'auto':
      return Math.min(max, 1.25);
    default:
      return 1;
  }
}

export interface AdaptiveDecision {
  fraction: number;
  fps: number;
  dpr: number;
  changed: boolean;
}

/**
 * Auto quality controller. Fed with the number of frames actually delivered in
 * a sampling window, it lowers the workload quickly when the device cannot keep
 * up and raises it slowly after sustained headroom. It never exceeds the
 * Standard tier and never adapts while the tab is hidden (the caller does not
 * sample then).
 */
export class AdaptiveQuality {
  fraction: number;
  fps: number;
  dpr: number;
  private goodWindows = 0;

  constructor(
    private readonly profile: SculptureProfile,
    private readonly ceiling = { fps: 45, dpr: Math.min(profile.maxDpr, 1.5) },
  ) {
    this.fraction = profile.startFraction;
    this.fps = profile.fps;
    this.dpr = Math.min(1.25, profile.maxDpr);
  }

  /** @param delivered frames rendered; @param windowMs sampling window length. */
  sample(delivered: number, windowMs: number): AdaptiveDecision {
    const unchanged = { fraction: this.fraction, fps: this.fps, dpr: this.dpr, changed: false };
    if (!this.profile.adaptive || windowMs < 1000) return unchanged;
    const measured = (delivered * 1000) / windowMs;
    if (measured < this.fps * 0.8) {
      this.goodWindows = 0;
      if (this.dpr > 1) this.dpr = 1;
      else if (this.fraction > this.profile.minFraction) this.fraction = Math.max(this.profile.minFraction, this.fraction * 0.75);
      else if (this.fps > 24) this.fps = 24;
      else return unchanged;
      return { fraction: this.fraction, fps: this.fps, dpr: this.dpr, changed: true };
    }
    if (measured >= this.fps * 0.95) {
      this.goodWindows++;
      if (this.goodWindows < 3) return unchanged;
      this.goodWindows = 0;
      if (this.fraction < 1) this.fraction = Math.min(1, this.fraction * 1.15);
      else if (this.fps < this.ceiling.fps) this.fps = this.ceiling.fps;
      else return unchanged;
      return { fraction: this.fraction, fps: this.fps, dpr: this.dpr, changed: true };
    }
    this.goodWindows = 0;
    return unchanged;
  }
}
