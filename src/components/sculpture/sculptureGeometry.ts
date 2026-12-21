/**
 * Procedural, deterministic particle layouts for the home sculpture.
 *
 * The sculpture is a (2,3) torus knot rendered as a flat luminous ribbon. Each
 * particle stores only *parameters* — where along the knot it sits, its angle
 * around the ribbon's cross-section and its radial offset — and the vertex
 * shader turns them into positions every frame. Animation therefore costs a
 * few uniforms per frame, not a buffer upload.
 */

export const KNOT_P = 2;
export const KNOT_Q = 3;
export const KNOT_TUBE = 0.42;
/** Strands: parallel luminous threads running along the ribbon surface. */
export const FILAMENTS = 26;
/** Ribbon cross-section half-extents (normal, binormal); mirrored in the vertex shader. */
export const RIBBON_WIDTH = 0.31;
export const RIBBON_HEIGHT = 0.13;
/** Integer number of half-twists of the ribbon over one loop, so strands join seamlessly. */
export const RIBBON_TWIST = 1;
/** Halo particles sit just outside the ribbon, up to this radial factor. */
export const HALO_MAX = 1.55;
const TAU = Math.PI * 2;
const GOLDEN = 0.6180339887498949;

export function mulberry32(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Centre-line point of the knot; mirrors `knot()` in the vertex shader. */
export function knotPoint(t: number): [number, number, number] {
  const r = 1 + KNOT_TUBE * Math.cos(KNOT_Q * t);
  return [r * Math.cos(KNOT_P * t), r * Math.sin(KNOT_P * t), -KNOT_TUBE * Math.sin(KNOT_Q * t)];
}

export interface KnotAttributes {
  /** xyz = (phi, crossSectionAngle, radial) — parameters, not positions. */
  params: Float32Array;
  seeds: Float32Array;
}

export type KnotParticleKind = 'strand' | 'interior' | 'halo';

/** Classifies a particle by its radial parameter; the vertex shader uses the same thresholds. */
export function knotParticleKind(radial: number): KnotParticleKind {
  if (radial < 0.96) return 'interior';
  if (radial <= 1.04) return 'strand';
  return 'halo';
}

/**
 * Particle layout. Of every 20 particles, 15 sit on one of the `FILAMENTS`
 * strands, 3 fill the ribbon interior and 2 form a faint halo around it.
 *
 * Strand particles are spaced along the knot by the golden-ratio sequence, so
 * each strand reads as a continuous beaded thread rather than random dust, and
 * every strand flows at one shared speed in the shader, so the spacing holds
 * over time. Because the sequence is low-discrepancy and the kinds are
 * interleaved, the first `count * fraction` particles still cover the whole
 * knot at any fraction and the adaptive renderer can shrink the draw range
 * without visible holes.
 */
export function createKnotAttributes(count: number, seed = 11): KnotAttributes {
  const rnd = mulberry32(seed);
  const params = new Float32Array(count * 3);
  const seeds = new Float32Array(count);
  const perStrand = new Uint32Array(FILAMENTS);
  const strandPhase = Array.from({ length: FILAMENTS }, () => rnd());
  let fill = 0;
  for (let i = 0; i < count; i++) {
    const slot = i % 20;
    let phi: number;
    let angle: number;
    let radial: number;
    if (slot < 15) {
      // Visit strands in a stride that is coprime with FILAMENTS, so a prefix touches all of them.
      const strand = (Math.floor(i / 20) * 15 + slot) * 7 % FILAMENTS;
      const k = perStrand[strand]!++;
      phi = ((k * GOLDEN + strandPhase[strand]!) % 1) * TAU;
      angle = (strand / FILAMENTS) * TAU + (rnd() - 0.5) * 0.02;
      radial = 1 + (rnd() - 0.5) * 0.03;
    } else {
      const k = fill++;
      phi = ((k * GOLDEN + 0.37) % 1) * TAU;
      angle = rnd() * TAU;
      radial = slot < 18 ? Math.sqrt(rnd()) * 0.9 : 1.08 + rnd() * (HALO_MAX - 1.08);
    }
    params[i * 3] = phi;
    params[i * 3 + 1] = angle;
    params[i * 3 + 2] = radial;
    seeds[i] = rnd();
  }
  return { params, seeds };
}

/**
 * Strand lines as segment pairs: `segments` straight pieces per strand, each
 * vertex = (phi, baseAngle, 1). Mirrors the strand angles used by the particles.
 */
export function createStrandLines(segments: number): Float32Array {
  const data = new Float32Array(FILAMENTS * segments * 2 * 3);
  let i = 0;
  for (let s = 0; s < FILAMENTS; s++) {
    const angle = (s / FILAMENTS) * TAU;
    for (let k = 0; k < segments; k++) {
      for (const end of [k, k + 1]) {
        data[i++] = (end / segments) * TAU;
        data[i++] = angle;
        data[i++] = 1;
      }
    }
  }
  return data;
}

/** Soft glow sprites along the centre line: a cheap stand-in for bloom. */
export function createGlowAttributes(count: number): Float32Array {
  const data = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    data[i * 3] = ((i * GOLDEN) % 1) * TAU;
    data[i * 3 + 1] = (i * 0.7548776662) % 1;
    data[i * 3 + 2] = (i * 0.5698402910) % 1;
  }
  return data;
}

/** Orbit particles: `heads` bright points, each followed by a fading trail of `trail` points. */
export function createOrbitAttributes(heads: number, trail: number, seed = 5): Float32Array {
  const rnd = mulberry32(seed);
  const data = new Float32Array(heads * trail * 3);
  let i = 0;
  for (let h = 0; h < heads; h++) {
    const phase = rnd() * TAU;
    const speed = 0.08 + rnd() * 0.07;
    for (let k = 0; k < trail; k++) {
      data[i++] = phase;
      data[i++] = k / Math.max(1, trail);
      data[i++] = speed;
    }
  }
  return data;
}

/** Background dust in a thick shell around the sculpture. */
export function createDust(count: number, seed = 3): { positions: Float32Array; seeds: Float32Array } {
  const rnd = mulberry32(seed);
  const positions = new Float32Array(count * 3);
  const seeds = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const r = 2.2 + rnd() * 3.4;
    const theta = rnd() * TAU;
    const z = rnd() * 2 - 1;
    const s = Math.sqrt(1 - z * z);
    positions[i * 3] = r * s * Math.cos(theta);
    positions[i * 3 + 1] = r * z * 0.7;
    positions[i * 3 + 2] = r * s * Math.sin(theta) - 1.5;
    seeds[i] = rnd();
  }
  return { positions, seeds };
}

/**
 * The response to a saved thought: a bright wave that runs once around the
 * knot. Returns intensity 0..1 and the wave front (radians along the knot)
 * for `elapsed` seconds after the save.
 */
export const PULSE_DURATION_S = 2.6;
export function pulseAt(elapsed: number): { intensity: number; front: number } {
  if (!(elapsed >= 0) || elapsed >= PULSE_DURATION_S) return { intensity: 0, front: 0 };
  const rise = Math.min(1, elapsed / 0.18);
  const fall = 1 - Math.max(0, (elapsed - 0.18) / (PULSE_DURATION_S - 0.18));
  return { intensity: rise * fall * fall, front: (elapsed / PULSE_DURATION_S) * TAU * 1.1 };
}

/** Critically damped approach of `current` to `target` (frame-rate independent). */
export function damp(current: number, target: number, lambda: number, dt: number): number {
  return target + (current - target) * Math.exp(-lambda * dt);
}

/**
 * 2D projection of the knot's filaments for the SVG fallback. Points are in a
 * 0..100 viewBox; the same tilt as the WebGL default view.
 */
export function projectedKnotPaths(filaments = 7, samples = 260): string[] {
  const tiltX = 0.32;
  const tiltY = -0.28;
  const paths: string[] = [];
  for (let f = 0; f < filaments; f++) {
    const angle = (f / filaments) * TAU;
    let d = '';
    for (let s = 0; s <= samples; s++) {
      const t = (s / samples) * TAU;
      const p = knotPoint(t);
      const e = 0.01;
      const a = knotPoint(t + e);
      const b = knotPoint(t - e);
      const tx = a[0] - b[0];
      const ty = a[1] - b[1];
      const tz = a[2] - b[2];
      const tl = Math.hypot(tx, ty, tz) || 1;
      const T = [tx / tl, ty / tl, tz / tl] as const;
      const dot = p[0] * T[0] + p[1] * T[1] + p[2] * T[2];
      const nx0 = p[0] - dot * T[0];
      const ny0 = p[1] - dot * T[1];
      const nz0 = p[2] - dot * T[2];
      const nl = Math.hypot(nx0, ny0, nz0) || 1;
      const N = [nx0 / nl, ny0 / nl, nz0 / nl] as const;
      const B = [T[1] * N[2] - T[2] * N[1], T[2] * N[0] - T[0] * N[2], T[0] * N[1] - T[1] * N[0]] as const;
      const w = RIBBON_WIDTH * Math.cos(angle);
      const h = RIBBON_HEIGHT * Math.sin(angle);
      let x = p[0] + N[0] * w + B[0] * h;
      let y = p[1] + N[1] * w + B[1] * h;
      let z = p[2] + N[2] * w + B[2] * h;
      // Rotate around X, then Y.
      const y1 = y * Math.cos(tiltX) - z * Math.sin(tiltX);
      const z1 = y * Math.sin(tiltX) + z * Math.cos(tiltX);
      y = y1;
      z = z1;
      const x2 = x * Math.cos(tiltY) + z * Math.sin(tiltY);
      x = x2;
      const px = 50 + x * 26;
      const py = 50 - y * 26;
      d += `${s === 0 ? 'M' : 'L'}${px.toFixed(2)} ${py.toFixed(2)}`;
    }
    paths.push(d);
  }
  return paths;
}
