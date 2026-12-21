'use client';

import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import type { Thought } from '@/types';
import { canvasDpr } from '@/lib/graphics/quality';
import { usePreferencesStore } from '@/store/preferencesStore';
import { type ClusterId, type Direction, type GalaxyLayout, type GalaxyNode, neighborInDirection } from './galaxyLayout';

const CLUSTER_COLOR: Record<ClusterId, string> = {
  idea: '#b9a2ff',
  task: '#78dfff',
  feeling: '#f2a6cf',
  note: '#9fe8c8',
  none: '#dfe3f6',
};

/**
 * Deterministic decorative star field: (u, v, alpha, size) in unit screen
 * space. Two layers with different parallax give depth. Decorative stars are
 * at most two pixels, neutral in colour and never glow, so they cannot be
 * mistaken for thoughts.
 */
function starField(count: number, seed: number, minSize: number, maxSize: number, minAlpha: number, maxAlpha: number): Float32Array {
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const out = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    out[i * 4] = rnd();
    out[i * 4 + 1] = rnd();
    out[i * 4 + 2] = minAlpha + rnd() * (maxAlpha - minAlpha);
    out[i * 4 + 3] = minSize + rnd() * (maxSize - minSize);
  }
  return out;
}
const FAR_DUST = starField(460, 9, 0.7, 1.1, 0.08, 0.38);
const NEAR_DUST = starField(70, 31, 1.2, 1.9, 0.25, 0.6);
const DUST_LAYERS = [
  { stars: FAR_DUST, color: '210, 214, 255' },
  { stars: NEAR_DUST, color: '226, 230, 255' },
] as const;

/** Restrained nebula washes, anchored to the map with slow parallax: (u, v, radius factor, colour, alpha). */
const NEBULAE = [
  { u: 0.28, v: 0.32, r: 0.55, rgb: '136, 107, 255', a: 0.075 },
  { u: 0.76, v: 0.62, r: 0.5, rgb: '120, 223, 255', a: 0.05 },
  { u: 0.55, v: 0.9, r: 0.42, rgb: '185, 162, 255', a: 0.045 },
] as const;

/** Share of the viewport the backdrop extends beyond each edge, for parallax. */
const BACKDROP_MARGIN = 0.12;
/** Parallax of the pre-rendered backdrop (nebulae and far dust) and of the near dust. */
const BACKDROP_PARALLAX = 0.06;
const NEAR_PARALLAX = 0.16;

interface Backdrop {
  w: number;
  h: number;
  canvas: HTMLCanvasElement;
}

/**
 * Pre-renders the nebula washes and the far dust once per canvas size, with a
 * margin for parallax. A redraw then costs one image blit plus a few dozen
 * near-dust fills instead of full-viewport gradients and hundreds of fills.
 */
function buildBackdrop(w: number, h: number): Backdrop | null {
  if (typeof document === 'undefined') return null;
  const mx = w * BACKDROP_MARGIN;
  const my = h * BACKDROP_MARGIN;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w + mx * 2));
  canvas.height = Math.max(1, Math.round(h + my * 2));
  const g = canvas.getContext('2d');
  if (!g) return null;
  const span = Math.max(w, h);
  for (const b of NEBULAE) {
    const x = mx + b.u * w;
    const y = my + b.v * h;
    const r = b.r * span;
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, `rgba(${b.rgb}, ${b.a})`);
    grad.addColorStop(0.55, `rgba(${b.rgb}, ${b.a * 0.35})`);
    grad.addColorStop(1, `rgba(${b.rgb}, 0)`);
    g.fillStyle = grad;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  const far = DUST_LAYERS[0].stars;
  for (let i = 0; i < far.length; i += 4) {
    g.fillStyle = `rgba(${DUST_LAYERS[0].color}, ${far[i + 2]})`;
    g.fillRect(far[i]! * canvas.width, far[i + 1]! * canvas.height, far[i + 3]!, far[i + 3]!);
  }
  return { w, h, canvas };
}

/** Above this many explicit links, lines use flat colour instead of per-line gradients. */
const GRADIENT_EDGE_LIMIT = 400;

const MIN_ZOOM = 0.12;
const MAX_ZOOM = 4;
/** Above this many stars, far-out zoom levels draw plain dots instead of glow sprites. */
const LOD_THRESHOLD = 1500;

interface Camera {
  x: number;
  y: number;
  zoom: number;
}

export interface GalaxyCanvasHandle {
  zoomBy: (factor: number) => void;
  fit: () => void;
  centerOn: (id: string) => void;
}

interface Props {
  layout: GalaxyLayout;
  edges: ReadonlyArray<readonly [string, string]>;
  thoughtsById: ReadonlyMap<string, Thought>;
  /** null: everything matches. */
  matches: ReadonlySet<string> | null;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  reducedMotion: boolean;
  describedBy?: string;
}

function makeSprite(color: string): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  if (!g) return null;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  // Hot centre, coloured corona, long faint falloff.
  grad.addColorStop(0, '#ffffff');
  grad.addColorStop(0.1, color);
  grad.addColorStop(0.24, `${color}b0`);
  grad.addColorStop(0.5, `${color}2e`);
  grad.addColorStop(0.75, `${color}0c`);
  grad.addColorStop(1, `${color}00`);
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return c;
}

/**
 * Canvas 2D star map. Renders on demand (camera moves, data or selection
 * changes) rather than every frame, culls stars outside the viewport and
 * switches to a cheaper level of detail for very large archives. The DOM cost
 * is constant regardless of how many thoughts exist.
 */
export const GalaxyCanvas = forwardRef<GalaxyCanvasHandle, Props>(function GalaxyCanvas(
  { layout, edges, thoughtsById, matches, selectedId, onSelect, reducedMotion, describedBy },
  handleRef,
) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const quality = usePreferencesStore((s) => s.prefs.graphicsQuality);
  const camera = useRef<Camera>({ x: 0, y: 0, zoom: 1 });
  const target = useRef<Camera>({ x: 0, y: 0, zoom: 1 });
  const size = useRef({ w: 0, h: 0, dpr: 1 });
  const raf = useRef<number | null>(null);
  const userMoved = useRef(false);
  const sprites = useRef<Map<ClusterId, HTMLCanvasElement | null>>(new Map());
  const backdrop = useRef<Backdrop | null>(null);
  const [hover, setHover] = useState<{ id: string; x: number; y: number } | null>(null);
  const hoverRef = useRef<string | null>(null);
  const props = useRef({ layout, edges, matches, selectedId, reducedMotion });
  props.current = { layout, edges, matches, selectedId, reducedMotion };

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const { w, h, dpr } = size.current;
    const { layout: L, edges: E, matches: M, selectedId: sel } = props.current;
    const cam = camera.current;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const sx = (x: number) => (x - cam.x) * cam.zoom + w / 2;
    const sy = (y: number) => (y - cam.y) * cam.zoom + h / 2;
    const margin = 40;
    const visible = (x: number, y: number) => x > -margin && x < w + margin && y > -margin && y < h + margin;
    // Stars grow sub-linearly with zoom so a zoomed-out map stays legible.
    const scale = Math.pow(cam.zoom, 0.6) * 1.2;
    const large = L.nodes.length > LOD_THRESHOLD;
    const lod = large && cam.zoom < 0.45;
    const isMatch = (id: string) => !M || M.has(id);

    // Decorative background in screen space with slow parallax: depth without data.
    if (!backdrop.current || backdrop.current.w !== w || backdrop.current.h !== h) backdrop.current = buildBackdrop(w, h);
    const bd = backdrop.current;
    if (bd) {
      const limitX = w * BACKDROP_MARGIN;
      const limitY = h * BACKDROP_MARGIN;
      const bx = Math.max(-limitX, Math.min(limitX, cam.x * cam.zoom * BACKDROP_PARALLAX));
      const by = Math.max(-limitY, Math.min(limitY, cam.y * cam.zoom * BACKDROP_PARALLAX));
      ctx.drawImage(bd.canvas, -limitX - bx, -limitY - by, w + limitX * 2, h + limitY * 2);
    }
    const near = DUST_LAYERS[1];
    const px = cam.x * cam.zoom * NEAR_PARALLAX;
    const py = cam.y * cam.zoom * NEAR_PARALLAX;
    for (let i = 0; i < near.stars.length; i += 4) {
      const x = (((near.stars[i]! * w - px) % w) + w) % w;
      const y = (((near.stars[i + 1]! * h - py) % h) + h) % h;
      ctx.fillStyle = `rgba(${near.color}, ${near.stars[i + 2]})`;
      ctx.fillRect(x, y, near.stars[i + 3]!, near.stars[i + 3]!);
    }

    // Soft nebula behind each category cluster (the colour key of the map).
    for (const c of L.clusters) {
      const x = sx(c.x);
      const y = sy(c.y);
      const r = Math.max(56, c.radius * cam.zoom * 2.1);
      if (x + r < 0 || x - r > w || y + r < 0 || y - r > h) continue;
      const grad = ctx.createRadialGradient(x, y, 0, x, y, r);
      grad.addColorStop(0, `${CLUSTER_COLOR[c.id]}30`);
      grad.addColorStop(0.35, `${CLUSTER_COLOR[c.id]}17`);
      grad.addColorStop(0.7, `${CLUSTER_COLOR[c.id]}07`);
      grad.addColorStop(1, `${CLUSTER_COLOR[c.id]}00`);
      ctx.fillStyle = grad;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }

    // Constellation lines: explicit relationships only. A wide faint pass gives
    // them light; the fine pass carries a gradient between the two categories.
    const gradients = E.length <= GRADIENT_EDGE_LIMIT;
    for (const [a, b] of E) {
      const na = L.byId.get(a);
      const nb = L.byId.get(b);
      if (!na || !nb) continue;
      const x1 = sx(na.x);
      const y1 = sy(na.y);
      const x2 = sx(nb.x);
      const y2 = sy(nb.y);
      if (!visible(x1, y1) && !visible(x2, y2)) continue;
      const highlighted = sel === a || sel === b;
      const dim = !isMatch(a) || !isMatch(b);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      if (dim) {
        ctx.lineWidth = 1;
        ctx.strokeStyle = 'rgba(185, 162, 255, 0.08)';
        ctx.stroke();
        continue;
      }
      ctx.lineWidth = highlighted ? 5 : 3;
      ctx.strokeStyle = highlighted ? 'rgba(203, 188, 255, 0.16)' : 'rgba(185, 162, 255, 0.06)';
      ctx.stroke();
      ctx.lineWidth = highlighted ? 1.6 : 1.1;
      ctx.globalAlpha = highlighted ? 0.95 : 0.55;
      if (gradients && na.cluster !== nb.cluster) {
        const grad = ctx.createLinearGradient(x1, y1, x2, y2);
        grad.addColorStop(0, CLUSTER_COLOR[na.cluster]);
        grad.addColorStop(1, CLUSTER_COLOR[nb.cluster]);
        ctx.strokeStyle = grad;
      } else ctx.strokeStyle = CLUSTER_COLOR[na.cluster];
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    // Stars.
    for (const n of L.nodes) {
      const x = sx(n.x);
      const y = sy(n.y);
      if (!visible(x, y)) continue;
      const match = isMatch(n.id);
      ctx.globalAlpha = match ? 1 : 0.14;
      const r = Math.max(0.8, n.r * scale);
      if (lod) {
        ctx.fillStyle = CLUSTER_COLOR[n.cluster];
        ctx.fillRect(x - r * 0.6, y - r * 0.6, r * 1.2, r * 1.2);
        continue;
      }
      let sprite = sprites.current.get(n.cluster);
      if (sprite === undefined) {
        sprite = makeSprite(CLUSTER_COLOR[n.cluster]);
        sprites.current.set(n.cluster, sprite);
      }
      const g = r * (n.id === sel ? 6.4 : large ? 3.5 : 4);
      if (sprite) ctx.drawImage(sprite, x - g, y - g, g * 2, g * 2);
      ctx.fillStyle = '#f8f7ff';
      ctx.beginPath();
      ctx.arc(x, y, r * 0.6, 0, Math.PI * 2);
      ctx.fill();
      if (n.favorite && match) {
        ctx.strokeStyle = 'rgba(246, 244, 255, 0.7)';
        ctx.lineWidth = 0.8;
        const s = r * 2.6;
        ctx.beginPath();
        ctx.moveTo(x - s, y);
        ctx.lineTo(x + s, y);
        ctx.moveTo(x, y - s);
        ctx.lineTo(x, y + s);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;

    const ring = (id: string | null, color: string, width: number, extra: number) => {
      const n = id ? L.byId.get(id) : null;
      if (!n) return;
      const x = sx(n.x);
      const y = sy(n.y);
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.arc(x, y, Math.max(6, n.r * scale * 2.4) + extra, 0, Math.PI * 2);
      ctx.stroke();
    };
    ring(hoverRef.current !== sel ? hoverRef.current : null, 'rgba(203, 188, 255, 0.6)', 1, 0);
    ring(sel, 'rgba(214, 202, 255, 0.95)', 1.5, 2);
    ring(sel, 'rgba(185, 162, 255, 0.28)', 1, 9);
    // Observatory reticle: four short ticks make the selection readable at any zoom.
    const selected = sel ? L.byId.get(sel) : null;
    if (selected) {
      const x = sx(selected.x);
      const y = sy(selected.y);
      const inner = Math.max(6, selected.r * scale * 2.4) + 12;
      ctx.strokeStyle = 'rgba(214, 202, 255, 0.8)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        ctx.moveTo(x + dx * inner, y + dy * inner);
        ctx.lineTo(x + dx * (inner + 7), y + dy * (inner + 7));
      }
      ctx.stroke();
    }

    // Cluster labels last, so stars and lines never cover them (only when clusters are distinguishable).
    if (cam.zoom > 0.22) {
      ctx.textAlign = 'center';
      ctx.letterSpacing = '0.16em';
      ctx.strokeStyle = 'rgba(5, 8, 17, 0.85)';
      ctx.lineWidth = 4;
      ctx.lineJoin = 'round';
      for (const c of L.clusters) {
        const x = sx(c.x);
        const y = sy(c.y - c.radius) - 16;
        if (!visible(x, y)) continue;
        const label = c.label.toUpperCase();
        const count = String(c.count);
        ctx.font = '600 13px var(--font-inter), system-ui, sans-serif';
        const lw = ctx.measureText(label).width;
        ctx.font = '500 12px var(--font-inter), system-ui, sans-serif';
        const cw = ctx.measureText(count).width;
        const left = x - (lw + 8 + cw) / 2;
        ctx.textAlign = 'left';
        ctx.font = '600 13px var(--font-inter), system-ui, sans-serif';
        ctx.strokeText(label, left, y);
        ctx.fillStyle = CLUSTER_COLOR[c.id];
        ctx.globalAlpha = 0.92;
        ctx.fillText(label, left, y);
        ctx.font = '500 12px var(--font-inter), system-ui, sans-serif';
        ctx.globalAlpha = 1;
        ctx.strokeText(count, left + lw + 8, y);
        ctx.fillStyle = '#a6adc8';
        ctx.globalAlpha = 0.85;
        ctx.fillText(count, left + lw + 8, y);
        ctx.globalAlpha = 1;
      }
      ctx.letterSpacing = '0px';
    }
  }, []);

  const schedule = useCallback(() => {
    if (raf.current !== null) return;
    raf.current = requestAnimationFrame(function step() {
      raf.current = null;
      const cam = camera.current;
      const t = target.current;
      if (props.current.reducedMotion) {
        Object.assign(cam, t);
      } else {
        cam.x += (t.x - cam.x) * 0.22;
        cam.y += (t.y - cam.y) * 0.22;
        cam.zoom += (t.zoom - cam.zoom) * 0.22;
        const settled = Math.abs(t.x - cam.x) < 0.05 && Math.abs(t.y - cam.y) < 0.05 && Math.abs(t.zoom - cam.zoom) < 0.0005;
        if (settled) Object.assign(cam, t);
        else raf.current = requestAnimationFrame(step);
      }
      draw();
    });
  }, [draw]);

  const setTarget = useCallback(
    (next: Partial<Camera>, immediate = false) => {
      const t = target.current;
      Object.assign(t, next);
      t.zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, t.zoom));
      if (immediate) Object.assign(camera.current, t);
      schedule();
    },
    [schedule],
  );

  const fit = useCallback(
    (immediate = false) => {
      const { w, h } = size.current;
      if (!w || !h) return;
      const b = props.current.layout.bounds;
      const bw = b.maxX - b.minX + 120;
      const bh = b.maxY - b.minY + 140;
      const zoom = Math.min(2.2, Math.min(w / bw, h / bh));
      setTarget({ x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2, zoom }, immediate);
    },
    [setTarget],
  );

  const centerOn = useCallback(
    (id: string) => {
      const n = props.current.layout.byId.get(id);
      if (!n) return;
      setTarget({ x: n.x, y: n.y, zoom: Math.max(target.current.zoom, 1.1) });
    },
    [setTarget],
  );

  useImperativeHandle(
    handleRef,
    () => ({
      zoomBy: (factor) => {
        userMoved.current = true;
        setTarget({ zoom: target.current.zoom * factor });
      },
      fit: () => {
        userMoved.current = false;
        fit();
      },
      centerOn,
    }),
    [setTarget, fit, centerOn],
  );

  // Size the canvas to its box.
  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    const resize = () => {
      const rect = wrap.getBoundingClientRect();
      const dpr = canvasDpr(quality, Math.min(window.devicePixelRatio || 1, 2));
      size.current = { w: rect.width, h: rect.height, dpr };
      canvas.width = Math.max(1, Math.round(rect.width * dpr));
      canvas.height = Math.max(1, Math.round(rect.height * dpr));
      if (!userMoved.current) fit(true);
      else schedule();
    };
    resize();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    observer?.observe(wrap);
    return () => observer?.disconnect();
  }, [quality, fit, schedule]);

  // Re-fit when the set of stars changes size substantially; otherwise just redraw.
  const nodeCount = layout.nodes.length;
  useEffect(() => {
    if (!userMoved.current) fit(true);
    else schedule();
  }, [nodeCount, fit, schedule]);

  useEffect(() => {
    schedule();
  }, [layout, edges, matches, selectedId, schedule]);

  useEffect(() => () => {
    if (raf.current !== null) cancelAnimationFrame(raf.current);
    raf.current = null;
  }, []);

  // Pointer interaction: pan, pinch, wheel zoom, tap to select, hover preview.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const pointers = new Map<number, { x: number; y: number }>();
    let moved = false;
    let pinchDist = 0;
    const local = (e: { clientX: number; clientY: number }) => {
      const rect = canvas.getBoundingClientRect();
      return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    };
    const toWorld = (p: { x: number; y: number }) => {
      const cam = camera.current;
      const { w, h } = size.current;
      return { x: (p.x - w / 2) / cam.zoom + cam.x, y: (p.y - h / 2) / cam.zoom + cam.y };
    };
    const hit = (p: { x: number; y: number }, radiusPx: number) => {
      const wpt = toWorld(p);
      const M = props.current.matches;
      return props.current.layout.index.nearest(wpt.x, wpt.y, radiusPx / camera.current.zoom, (n) => !M || M.has(n.id));
    };
    const zoomAt = (p: { x: number; y: number }, factor: number) => {
      const before = toWorld(p);
      const t = target.current;
      const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, t.zoom * factor));
      const { w, h } = size.current;
      userMoved.current = true;
      setTarget({ zoom, x: before.x - (p.x - w / 2) / zoom, y: before.y - (p.y - h / 2) / zoom }, true);
    };

    const onDown = (e: PointerEvent) => {
      canvas.setPointerCapture?.(e.pointerId);
      pointers.set(e.pointerId, local(e));
      moved = false;
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        pinchDist = Math.hypot(a!.x - b!.x, a!.y - b!.y);
      }
    };
    const onMove = (e: PointerEvent) => {
      const p = local(e);
      const prev = pointers.get(e.pointerId);
      if (!prev) {
        if (e.pointerType === 'mouse') {
          const n = hit(p, 14);
          const id = n?.id ?? null;
          if (id !== hoverRef.current) {
            hoverRef.current = id;
            setHover(n ? { id: n.id, x: p.x, y: p.y } : null);
            canvas.style.cursor = n ? 'pointer' : 'grab';
            schedule();
          }
        }
        return;
      }
      pointers.set(e.pointerId, p);
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        const dist = Math.hypot(a!.x - b!.x, a!.y - b!.y);
        if (pinchDist > 0) zoomAt({ x: (a!.x + b!.x) / 2, y: (a!.y + b!.y) / 2 }, dist / pinchDist);
        pinchDist = dist;
        moved = true;
        return;
      }
      const dx = p.x - prev.x;
      const dy = p.y - prev.y;
      if (Math.abs(dx) + Math.abs(dy) > 0) {
        if (!moved && Math.hypot(dx, dy) < 3) return;
        moved = true;
        userMoved.current = true;
        const zoom = camera.current.zoom;
        setTarget({ x: target.current.x - dx / zoom, y: target.current.y - dy / zoom }, true);
        if (hoverRef.current) {
          hoverRef.current = null;
          setHover(null);
        }
      }
    };
    const onUp = (e: PointerEvent) => {
      const p = pointers.get(e.pointerId);
      pointers.delete(e.pointerId);
      if (pointers.size < 2) pinchDist = 0;
      if (!p || moved) return;
      const n = hit(p, e.pointerType === 'touch' ? 26 : 16);
      onSelect(n?.id ?? null);
    };
    const onCancel = (e: PointerEvent) => {
      pointers.delete(e.pointerId);
      pinchDist = 0;
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const factor = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0016));
      zoomAt(local(e), factor);
    };
    const onLeave = () => {
      if (hoverRef.current) {
        hoverRef.current = null;
        setHover(null);
        schedule();
      }
    };
    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointercancel', onCancel);
    canvas.addEventListener('pointerleave', onLeave);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointercancel', onCancel);
      canvas.removeEventListener('pointerleave', onLeave);
      canvas.removeEventListener('wheel', onWheel);
    };
  }, [onSelect, setTarget, schedule]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    const L = props.current.layout;
    const M = props.current.matches;
    const candidates = M ? L.nodes.filter((n) => M.has(n.id)) : L.nodes;
    const dirs: Record<string, Direction> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };
    const dir = dirs[e.key];
    if (dir) {
      e.preventDefault();
      const current = selectedId ? L.byId.get(selectedId) : undefined;
      let next: GalaxyNode | null | undefined;
      if (!current || (M && !M.has(current.id))) {
        // Start from the star nearest the view centre.
        const c = target.current;
        next = L.index.nearest(c.x, c.y, Infinity, (n) => !M || M.has(n.id)) ?? candidates[0];
      } else next = neighborInDirection(current, candidates, dir);
      if (next) {
        onSelect(next.id);
        centerOn(next.id);
      }
      return;
    }
    if (e.key === '+' || e.key === '=') {
      e.preventDefault();
      userMoved.current = true;
      setTarget({ zoom: target.current.zoom * 1.25 });
    } else if (e.key === '-' || e.key === '_') {
      e.preventDefault();
      userMoved.current = true;
      setTarget({ zoom: target.current.zoom / 1.25 });
    } else if (e.key === '0') {
      e.preventDefault();
      userMoved.current = false;
      fit();
    } else if (e.key === 'Escape' && selectedId) {
      e.preventDefault();
      e.stopPropagation();
      onSelect(null);
    }
  };

  const hovered = hover ? thoughtsById.get(hover.id) : undefined;

  return (
    <div ref={wrapRef} className="absolute inset-0 overflow-hidden">
      <canvas
        ref={canvasRef}
        tabIndex={0}
        role="application"
        aria-roledescription="star map"
        aria-label={`Thought galaxy, ${layout.nodes.length} stars`}
        aria-describedby={describedBy}
        className="block h-full w-full cursor-grab touch-none rounded-none outline-none focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-lavender"
        onKeyDown={onKeyDown}
        data-testid="galaxy-canvas"
        data-star-count={layout.nodes.length}
      />
      {hovered && hover && hover.id !== selectedId && (
        <div
          className="vs-glass pointer-events-none absolute z-10 max-w-64 px-3 py-2 text-sm text-ink"
          style={{ left: Math.min(hover.x + 14, size.current.w - 270), top: hover.y + 14 }}
          aria-hidden="true"
        >
          <p className="line-clamp-3">{hovered.content}</p>
        </div>
      )}
    </div>
  );
});
