import { describe, expect, it } from 'vitest';
import { chooseSculptureRenderMode, detectWebGL } from '@/components/core/webgl';
import { resolveReducedMotion } from '@/hooks/useReducedMotion';
import {
  FILAMENTS,
  HALO_MAX,
  KNOT_TUBE,
  PULSE_DURATION_S,
  createDust,
  createGlowAttributes,
  createKnotAttributes,
  createOrbitAttributes,
  damp,
  knotParticleKind,
  knotPoint,
  projectedKnotPaths,
  pulseAt,
} from '@/components/sculpture/sculptureGeometry';
import { AdaptiveQuality, sculptureProfile } from '@/lib/graphics/quality';

describe('sculpture render mode (fallbacks)', () => {
  const base = { webglAvailable: true, reducedMotion: false, quality: 'auto' as const, webglFailed: false };
  it('uses animated WebGL when available', () => expect(chooseSculptureRenderMode(base)).toBe('webgl'));
  it('falls back to SVG without WebGL', () => expect(chooseSculptureRenderMode({ ...base, webglAvailable: false })).toBe('fallback'));
  it('falls back to SVG after a WebGL failure', () => expect(chooseSculptureRenderMode({ ...base, webglFailed: true })).toBe('fallback'));
  it('draws a still frame with reduced motion', () => expect(chooseSculptureRenderMode({ ...base, reducedMotion: true })).toBe('still'));
  it('draws a still frame for the Reduced Motion graphics setting', () =>
    expect(chooseSculptureRenderMode({ ...base, quality: 'reduced' })).toBe('still'));
  it('never uses WebGL when it is unavailable, whatever the tier', () =>
    expect(chooseSculptureRenderMode({ ...base, quality: 'cinematic', webglAvailable: false })).toBe('fallback'));

  it('detectWebGL returns false when no context can be created', () => {
    const doc = { createElement: () => ({ getContext: () => null }) } as unknown as Document;
    expect(detectWebGL(doc)).toBe(false);
  });

  it('detectWebGL returns false when context creation throws', () => {
    const doc = {
      createElement: () => ({
        getContext: () => {
          throw new Error('blocked');
        },
      }),
    } as unknown as Document;
    expect(detectWebGL(doc)).toBe(false);
  });

  it('detectWebGL releases its probe context', () => {
    let lost = false;
    const gl = { getExtension: () => ({ loseContext: () => (lost = true) }) };
    const doc = { createElement: () => ({ getContext: () => gl }) } as unknown as Document;
    expect(detectWebGL(doc)).toBe(true);
    expect(lost).toBe(true);
  });
});

describe('reduced motion resolution', () => {
  it('follows the system setting unless overridden', () => {
    expect(resolveReducedMotion('system', true)).toBe(true);
    expect(resolveReducedMotion('system', false)).toBe(false);
    expect(resolveReducedMotion('reduce', false)).toBe(true);
    expect(resolveReducedMotion('full', true)).toBe(false);
  });
});

describe('sculpture geometry', () => {
  it('is deterministic and stores parameters, not positions', () => {
    const a = createKnotAttributes(500, 3);
    const b = createKnotAttributes(500, 3);
    expect(a.params).toEqual(b.params);
    expect(a.seeds).toEqual(b.seeds);
    for (let i = 0; i < 500; i++) {
      expect(a.params[i * 3]).toBeGreaterThanOrEqual(0);
      expect(a.params[i * 3]).toBeLessThan(Math.PI * 2);
      expect(a.params[i * 3 + 2]).toBeLessThanOrEqual(HALO_MAX);
    }
  });

  it('any prefix of the buffer covers the whole knot (adaptive draw ranges leave no holes)', () => {
    const { params } = createKnotAttributes(4000);
    const sectors = new Set<number>();
    for (let i = 0; i < 1000; i++) sectors.add(Math.floor((params[i * 3]! / (Math.PI * 2)) * 24));
    expect(sectors.size).toBe(24);
  });

  it('strand particles are evenly spaced along every strand, so strands read as continuous threads', () => {
    const count = 12000;
    const { params } = createKnotAttributes(count);
    const byStrand = new Map<number, number[]>();
    let strands = 0;
    for (let i = 0; i < count; i++) {
      const radial = params[i * 3 + 2]!;
      if (knotParticleKind(radial) !== 'strand') continue;
      strands++;
      const lane = Math.round((params[i * 3 + 1]! / (Math.PI * 2)) * FILAMENTS) % FILAMENTS;
      byStrand.set(lane, [...(byStrand.get(lane) ?? []), params[i * 3]!]);
    }
    expect(strands / count).toBeCloseTo(0.75, 2);
    expect(byStrand.size).toBe(FILAMENTS);
    for (const phis of byStrand.values()) {
      phis.sort((a, b) => a - b);
      let maxGap = Math.PI * 2 - phis[phis.length - 1]! + phis[0]!;
      for (let k = 1; k < phis.length; k++) maxGap = Math.max(maxGap, phis[k]! - phis[k - 1]!);
      // Golden-ratio spacing keeps the largest gap within ~2.7x the mean (random placement: ~8-10x).
      expect(maxGap).toBeLessThan(((Math.PI * 2) / phis.length) * 2.7);
    }
  });

  it('classifies interior, strand and halo particles by their radial parameter', () => {
    expect(knotParticleKind(0.5)).toBe('interior');
    expect(knotParticleKind(1)).toBe('strand');
    expect(knotParticleKind(1.3)).toBe('halo');
    expect(createGlowAttributes(10)).toHaveLength(30);
  });

  it('the knot centre line stays within its torus', () => {
    for (let t = 0; t < Math.PI * 2; t += 0.1) {
      const [x, y, z] = knotPoint(t);
      expect(Math.hypot(x, y)).toBeGreaterThanOrEqual(1 - KNOT_TUBE - 1e-9);
      expect(Math.abs(z)).toBeLessThanOrEqual(KNOT_TUBE + 1e-9);
    }
  });

  it('orbit and dust buffers have the requested sizes', () => {
    expect(createOrbitAttributes(3, 10)).toHaveLength(3 * 10 * 3);
    const dust = createDust(50);
    expect(dust.positions).toHaveLength(150);
    expect(dust.seeds).toHaveLength(50);
  });

  it('the saved-thought pulse rises, travels around the knot and ends', () => {
    expect(pulseAt(-1).intensity).toBe(0);
    expect(pulseAt(0).intensity).toBe(0);
    expect(pulseAt(0.18).intensity).toBeCloseTo(1, 5);
    expect(pulseAt(1).front).toBeGreaterThan(pulseAt(0.5).front);
    expect(pulseAt(PULSE_DURATION_S).intensity).toBe(0);
  });

  it('damp converges independent of frame rate', () => {
    let a = 0;
    for (let i = 0; i < 60; i++) a = damp(a, 1, 3, 1 / 60);
    let b = 0;
    for (let i = 0; i < 30; i++) b = damp(b, 1, 3, 1 / 30);
    expect(a).toBeCloseTo(b, 6);
  });

  it('the SVG fallback paths are finite and inside the view box margin', () => {
    const paths = projectedKnotPaths(3, 60);
    expect(paths).toHaveLength(3);
    for (const d of paths) {
      const nums = d.match(/-?\d+(\.\d+)?/g)!.map(Number);
      expect(nums.every((n) => Number.isFinite(n) && n > -5 && n < 105)).toBe(true);
    }
  });
});

describe('graphics quality', () => {
  it('orders tiers by cost and starts Auto conservatively', () => {
    const lite = sculptureProfile('lite', false, 2);
    const standard = sculptureProfile('standard', false, 2);
    const cinematic = sculptureProfile('cinematic', false, 2);
    const auto = sculptureProfile('auto', false, 2);
    expect(lite.particles).toBeLessThan(standard.particles);
    expect(standard.particles).toBeLessThan(cinematic.particles);
    expect(lite.maxDpr).toBe(1);
    expect(cinematic.maxDpr).toBe(2);
    expect(auto.adaptive).toBe(true);
    expect(auto.particles * auto.startFraction).toBeLessThan(standard.particles);
    expect(auto.fps).toBeLessThanOrEqual(30);
    expect(auto.maxDpr).toBeLessThanOrEqual(1.25);
  });

  it('reduced motion and the Reduced tier draw a single still frame', () => {
    expect(sculptureProfile('cinematic', true).still).toBe(true);
    expect(sculptureProfile('reduced', false).still).toBe(true);
    expect(sculptureProfile('reduced', false).fps).toBe(0);
  });

  it('Auto lowers resolution, then particles, then frame rate when frames are missed', () => {
    const q = new AdaptiveQuality(sculptureProfile('auto', false, 2));
    const start = q.fraction;
    expect(q.sample(30, 2000)).toMatchObject({ changed: true, dpr: 1 });
    expect(q.sample(30, 2000).fraction).toBeLessThan(start);
    for (let i = 0; i < 10; i++) q.sample(10, 2000);
    expect(q.fraction).toBe(0.3);
    expect(q.fps).toBe(24);
    expect(q.sample(5, 2000).changed).toBe(false);
  });

  it('Auto raises detail only after sustained headroom and never above Standard', () => {
    const q = new AdaptiveQuality(sculptureProfile('auto', false, 1));
    expect(q.sample(60, 2000).changed).toBe(false);
    expect(q.sample(60, 2000).changed).toBe(false);
    expect(q.sample(60, 2000)).toMatchObject({ changed: true });
    for (let i = 0; i < 60; i++) q.sample(q.fps * 2, 2000);
    expect(q.fraction).toBe(1);
    expect(q.fps).toBe(45);
  });

  it('fixed tiers never adapt', () => {
    const q = new AdaptiveQuality(sculptureProfile('cinematic', false, 2));
    expect(q.sample(1, 2000).changed).toBe(false);
  });
});
