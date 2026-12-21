'use client';

import { useEffect, useRef } from 'react';
import { mulberry32 } from '@/components/sculpture/sculptureGeometry';
import { cn } from '@/lib/utils/cn';

/** Smooth 2D value noise in 0..1 (deterministic per `seed`). */
function valueNoise(seed: number) {
  const hash = (x: number, y: number) => {
    let h = (x * 374761393 + y * 668265263 + seed * 1442695041) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  const smooth = (t: number) => t * t * (3 - 2 * t);
  return (x: number, y: number) => {
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const fx = smooth(x - x0);
    const fy = smooth(y - y0);
    const a = hash(x0, y0) + (hash(x0 + 1, y0) - hash(x0, y0)) * fx;
    const b = hash(x0, y0 + 1) + (hash(x0 + 1, y0 + 1) - hash(x0, y0 + 1)) * fx;
    return a + (b - a) * fy;
  };
}

/** Height of the visible planet above the bottom edge; matches the scene's bottom padding (15dvh). */
const HORIZON_SHARE = 0.15;

/**
 * Draws the whole sky once: a faint galactic dust band, a still star field and
 * an original procedural planet whose limb forms the horizon — foreshortened
 * cloud bands on the surface, an inner rim light, layered atmospheric
 * scattering and a soft illumination centred on the horizon.
 */
function paintSky(ctx: CanvasRenderingContext2D, w: number, h: number, viewportHeight: number) {
  const rnd = mulberry32(42);
  ctx.clearRect(0, 0, w, h);

  // Galactic dust: a soft diagonal band of dim points and a few faint washes.
  const band = (t: number) => ({ x: (0.04 + t * 0.94) * w, y: (0.6 - t * 0.5) * h });
  for (const [t, radius, rgb, alpha] of [
    [0.18, 0.22, '150, 130, 255', 0.07],
    [0.55, 0.2, '120, 170, 255', 0.05],
    [0.86, 0.18, '185, 162, 255', 0.06],
  ] as const) {
    const p = band(t);
    const r = radius * Math.max(w, h);
    const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
    g.addColorStop(0, `rgba(${rgb}, ${alpha})`);
    g.addColorStop(1, `rgba(${rgb}, 0)`);
    ctx.fillStyle = g;
    ctx.fillRect(p.x - r, p.y - r, r * 2, r * 2);
  }
  const bandPoints = Math.min(1600, Math.round((w * h) / 1300));
  for (let i = 0; i < bandPoints; i++) {
    const p = band(rnd());
    const spread = (rnd() + rnd() + rnd() - 1.5) * 0.11 * h;
    ctx.fillStyle = `rgba(${rnd() < 0.5 ? '200, 190, 255' : '170, 210, 255'}, ${0.05 + rnd() * 0.2})`;
    ctx.fillRect(p.x + spread * 0.5, p.y + spread, 0.9, 0.9);
  }

  // Stars: denser towards the top, thinning towards the horizon glow.
  const count = Math.min(560, Math.round((w * h) / 2400));
  for (let i = 0; i < count; i++) {
    const x = rnd() * w;
    const y = Math.pow(rnd(), 1.35) * h;
    const r = rnd() < 0.06 ? 1.2 + rnd() * 0.8 : 0.35 + rnd() * 0.65;
    const a = 0.25 + rnd() * 0.65;
    const tint = rnd();
    ctx.fillStyle = tint < 0.2 ? `rgba(160, 225, 255, ${a})` : tint < 0.45 ? `rgba(205, 190, 255, ${a})` : `rgba(240, 242, 255, ${a})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Planet geometry: a large disc whose top edge is the horizon.
  const horizon = h - Math.max(48, viewportHeight * HORIZON_SHARE);
  const R = Math.max(1.8 * w, 1600) / 2;
  const cx = w / 2;
  const cy = horizon + R;
  const top = (x: number) => cy - Math.sqrt(Math.max(0, R * R - (x - cx) * (x - cx)));

  // Atmospheric scattering outside the limb: a thin bright layer and a wide lavender haze.
  const outer = ctx.createRadialGradient(cx, cy, R - 1, cx, cy, R + 150);
  outer.addColorStop(0, 'rgba(150, 190, 255, 0.62)');
  outer.addColorStop(0.03, 'rgba(120, 160, 255, 0.4)');
  outer.addColorStop(0.14, 'rgba(110, 120, 255, 0.16)');
  outer.addColorStop(0.45, 'rgba(136, 107, 255, 0.05)');
  outer.addColorStop(1, 'rgba(136, 107, 255, 0)');
  ctx.fillStyle = outer;
  ctx.fillRect(0, horizon - 160, w, h - horizon + 160);

  // Illumination centred on the horizon (sunlight scattering through the atmosphere).
  ctx.save();
  ctx.translate(cx, horizon);
  ctx.scale(1, 0.32);
  const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, w * 0.42);
  glow.addColorStop(0, 'rgba(190, 220, 255, 0.28)');
  glow.addColorStop(0.35, 'rgba(140, 170, 255, 0.12)');
  glow.addColorStop(1, 'rgba(136, 107, 255, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(-w * 0.42, -w * 0.42, w * 0.84, w * 0.84);
  ctx.restore();

  // Planet body.
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.clip();
  const depth = h - horizon;
  const body = ctx.createLinearGradient(0, horizon, 0, h);
  body.addColorStop(0, '#16224a');
  body.addColorStop(0.18, '#0c1532');
  body.addColorStop(1, '#050916');
  ctx.fillStyle = body;
  ctx.fillRect(0, horizon - 2, w, depth + 4);

  // Cloud formations: soft flattened ellipses clustered by noise. Features
  // near the limb are foreshortened (thin and dense), as on a real sphere.
  const noise = valueNoise(7);
  const clouds = Math.min(1600, Math.round(w * 0.95));
  for (let i = 0; i < clouds; i++) {
    const x = rnd() * w;
    const d = Math.pow(rnd(), 1.5);
    const surface = top(x);
    const y = surface + 3 + d * (h - surface);
    const n = noise(x / 150, d * 7);
    if (n < 0.42) continue;
    const rx = (14 + rnd() * 60) * (0.4 + d);
    const ry = rx * (0.035 + 0.13 * d);
    const a = (n - 0.42) * 0.13 * (1 - d * 0.6);
    ctx.fillStyle = rnd() < 0.35 ? `rgba(190, 175, 255, ${a})` : `rgba(150, 190, 255, ${a})`;
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Inner rim light and limb darkening towards the planet's centre.
  const rim = ctx.createRadialGradient(cx, cy, R - 90, cx, cy, R);
  rim.addColorStop(0, 'rgba(110, 140, 255, 0)');
  rim.addColorStop(0.8, 'rgba(120, 150, 255, 0.1)');
  rim.addColorStop(1, 'rgba(160, 200, 255, 0.34)');
  ctx.fillStyle = rim;
  ctx.fillRect(0, horizon - 2, w, depth + 4);
  const shade = ctx.createLinearGradient(0, horizon, 0, h);
  shade.addColorStop(0, 'rgba(3, 5, 11, 0)');
  shade.addColorStop(1, 'rgba(3, 5, 11, 0.55)');
  ctx.fillStyle = shade;
  ctx.fillRect(0, horizon - 2, w, depth + 4);
  ctx.restore();

  // The crisp limb, brightest where the light meets the horizon.
  const limb = ctx.createLinearGradient(0, 0, w, 0);
  limb.addColorStop(0, 'rgba(150, 180, 255, 0.25)');
  limb.addColorStop(0.5, 'rgba(205, 228, 255, 0.95)');
  limb.addColorStop(1, 'rgba(150, 180, 255, 0.25)');
  ctx.strokeStyle = limb;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(cx, cy, R, Math.PI, Math.PI * 2);
  ctx.stroke();
}

/**
 * Deep navy sky over a procedural planetary horizon. Everything is painted
 * once per resize onto a 2D canvas — no animation loop — so the scene costs
 * nothing while a session runs. During an active session (`calm`) the sky dims
 * slightly so the timer holds attention.
 */
export function FocusSky({ calm = false }: { calm?: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const draw = () => {
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (!w || !h) return;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      paintSky(ctx, w, h, window.innerHeight);
    };
    draw();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(draw) : null;
    observer?.observe(canvas);
    return () => observer?.disconnect();
  }, []);

  return (
    <div className="focus-sky" aria-hidden="true" data-calm={calm ? 'true' : 'false'}>
      <canvas ref={canvasRef} className={cn('focus-sky-canvas absolute inset-0 h-full w-full', calm && 'opacity-80')} data-testid="focus-sky" />
    </div>
  );
}
