'use client';

import { useEffect, useRef } from 'react';
import { mulberry32 } from '@/components/sculpture/sculptureGeometry';

/**
 * Deep navy sky with a still star field and a curved, illuminated planetary
 * horizon. The stars are drawn once per resize onto a 2D canvas — no animation
 * loop — so the scene costs nothing while a session runs.
 */
export function FocusSky() {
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
      ctx.clearRect(0, 0, w, h);
      const rnd = mulberry32(42);
      const count = Math.min(520, Math.round((w * h) / 2600));
      for (let i = 0; i < count; i++) {
        const x = rnd() * w;
        // Denser towards the top, thinning towards the horizon glow.
        const y = Math.pow(rnd(), 1.35) * h;
        const r = rnd() < 0.06 ? 1.2 + rnd() * 0.8 : 0.35 + rnd() * 0.65;
        const a = 0.25 + rnd() * 0.65;
        const tint = rnd();
        ctx.fillStyle = tint < 0.2 ? `rgba(160, 225, 255, ${a})` : tint < 0.45 ? `rgba(205, 190, 255, ${a})` : `rgba(240, 242, 255, ${a})`;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
      // Two faint nebula clouds made of dense, dim points.
      for (const [cx, cy, spread, color] of [
        [0.16, 0.2, 0.16, '180, 160, 255'],
        [0.84, 0.28, 0.14, '150, 190, 255'],
      ] as const) {
        for (let i = 0; i < 260; i++) {
          const angle = rnd() * Math.PI * 2;
          const dist = Math.pow(rnd(), 0.7) * spread * w;
          const x = cx * w + Math.cos(angle) * dist;
          const y = cy * h + Math.sin(angle) * dist * 0.55;
          ctx.fillStyle = `rgba(${color}, ${0.08 + rnd() * 0.25})`;
          ctx.fillRect(x, y, 0.9, 0.9);
        }
      }
    };
    draw();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(draw) : null;
    observer?.observe(canvas);
    return () => observer?.disconnect();
  }, []);

  return (
    <div className="focus-sky" aria-hidden="true">
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />
      <div className="focus-planet" />
    </div>
  );
}
