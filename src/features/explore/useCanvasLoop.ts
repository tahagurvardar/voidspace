'use client';

import { FrameBudget } from '@/lib/utils/frameBudget';
import { useCallback, useEffect, useRef, useState } from 'react';

export interface CanvasFrame {
  ctx: CanvasRenderingContext2D;
  /** Seconds since the previous frame (clamped). */
  dt: number;
  /** CSS pixel size of the canvas. */
  width: number;
  height: number;
}

export interface CanvasLoopOptions {
  /** Return false when there is nothing left to animate; the loop sleeps until `wake()`. */
  onFrame: (frame: CanvasFrame) => boolean | void;
  onResize?: (width: number, height: number) => void;
  /** Cap the backing-store resolution to keep fill-rate in check. */
  maxDpr?: number;
  /** Limit expensive drawing while preserving elapsed simulation time. */
  maxFps?: number;
}

/**
 * Owns a 2D canvas render loop: DPR-aware sizing, a single requestAnimationFrame
 * chain, sleeping when idle or when the tab is hidden, and full cleanup on unmount
 * (no leaked frames, observers or listeners).
 */
export function useCanvasLoop(canvasRef: React.RefObject<HTMLCanvasElement | null>, options: CanvasLoopOptions) {
  const optsRef = useRef(options);
  useEffect(() => {
    optsRef.current = options;
  });
  const wakeRef = useRef<() => void>(() => {});
  const [supported, setSupported] = useState(true);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let ctx: CanvasRenderingContext2D | null = null;
    try {
      ctx = canvas.getContext('2d', { alpha: false });
    } catch {
      ctx = null;
    }
    if (!ctx) {
      setSupported(false);
      return;
    }
    const context = ctx;
    let raf = 0;
    const budget = new FrameBudget();
    let width = 0;
    let height = 0;
    let appliedDpr = 0;
    let disposed = false;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, optsRef.current.maxDpr ?? 2);
      const nextWidth = Math.max(1, Math.round(rect.width));
      const nextHeight = Math.max(1, Math.round(rect.height));
      if (width === nextWidth && height === nextHeight && appliedDpr === dpr) return;
      width = nextWidth;
      height = nextHeight;
      appliedDpr = dpr;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      optsRef.current.onResize?.(width, height);
      wake();
    };

    const frame = (t: number) => {
      raf = 0;
      if (disposed || document.hidden) {
        budget.reset();
        return;
      }
      const dt = budget.step(t, optsRef.current.maxFps ?? 60);
      if (dt !== null && optsRef.current.onFrame({ ctx: context, dt, width, height }) === false) {
        budget.reset();
        return;
      }
      raf = requestAnimationFrame(frame);
    };

    const wake = () => {
      if (disposed || raf || document.hidden) return;
      raf = requestAnimationFrame(frame);
    };
    wakeRef.current = wake;

    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    const onVisibility = () => {
      if (document.hidden) {
        if (raf) cancelAnimationFrame(raf);
        raf = 0;
        budget.reset();
      } else {
        wake();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    resize();

    return () => {
      disposed = true;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      ro.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      wakeRef.current = () => {};
    };
  }, [canvasRef, options.maxDpr]);

  const wake = useCallback(() => wakeRef.current(), []);
  return { wake, supported };
}
