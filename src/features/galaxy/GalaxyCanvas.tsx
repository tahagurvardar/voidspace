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

/** Deterministic background dust: (u, v, alpha) triples in unit screen space. */
const DUST = (() => {
  let seed = 9;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const out: number[] = [];
  for (let i = 0; i < 260; i++) out.push(rnd(), rnd(), 0.12 + rnd() * 0.4);
  return out;
})();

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
  grad.addColorStop(0, color);
  grad.addColorStop(0.18, `${color}cc`);
  grad.addColorStop(0.45, `${color}33`);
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
    const scale = Math.pow(cam.zoom, 0.6);
    const lod = L.nodes.length > LOD_THRESHOLD && cam.zoom < 0.45;
    const isMatch = (id: string) => !M || M.has(id);

    // Background dust in screen space with slow parallax: depth without data.
    const px = cam.x * cam.zoom * 0.12;
    const py = cam.y * cam.zoom * 0.12;
    for (let i = 0; i < DUST.length; i += 3) {
      const x = (((DUST[i]! * w - px) % w) + w) % w;
      const y = (((DUST[i + 1]! * h - py) % h) + h) % h;
      ctx.fillStyle = `rgba(210, 214, 255, ${DUST[i + 2]})`;
      ctx.fillRect(x, y, 1, 1);
    }

    // Soft nebula behind each category cluster (the colour key of the map).
    for (const c of L.clusters) {
      const x = sx(c.x);
      const y = sy(c.y);
      const r = Math.max(40, c.radius * cam.zoom * 1.7);
      if (x + r < 0 || x - r > w || y + r < 0 || y - r > h) continue;
      const grad = ctx.createRadialGradient(x, y, 0, x, y, r);
      grad.addColorStop(0, `${CLUSTER_COLOR[c.id]}24`);
      grad.addColorStop(0.5, `${CLUSTER_COLOR[c.id]}0d`);
      grad.addColorStop(1, `${CLUSTER_COLOR[c.id]}00`);
      ctx.fillStyle = grad;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }

    // Cluster labels (only when the clusters are distinguishable).
    if (cam.zoom > 0.22) {
      ctx.font = '500 12px var(--font-inter), system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.letterSpacing = '0.12em';
      for (const c of L.clusters) {
        const x = sx(c.x);
        const y = sy(c.y - c.radius) - 14;
        if (!visible(x, y)) continue;
        ctx.fillStyle = 'rgba(166, 173, 200, 0.75)';
        ctx.fillText(`${c.label.toUpperCase()}  ${c.count}`, x, y);
      }
      ctx.letterSpacing = '0px';
    }

    // Constellation lines: explicit relationships only.
    ctx.lineWidth = 1;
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
      ctx.strokeStyle = highlighted ? 'rgba(203, 188, 255, 0.85)' : dim ? 'rgba(185, 162, 255, 0.08)' : 'rgba(185, 162, 255, 0.32)';
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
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
      const g = r * 4.2;
      if (sprite) ctx.drawImage(sprite, x - g, y - g, g * 2, g * 2);
      ctx.fillStyle = '#f6f4ff';
      ctx.beginPath();
      ctx.arc(x, y, r * 0.55, 0, Math.PI * 2);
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
    ring(hoverRef.current !== sel ? hoverRef.current : null, 'rgba(203, 188, 255, 0.5)', 1, 0);
    ring(sel, 'rgba(203, 188, 255, 0.95)', 1.5, 2);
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
