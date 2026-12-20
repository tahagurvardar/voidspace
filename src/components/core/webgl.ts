import type { GraphicsQuality } from '@/types';

/**
 * Detects whether a usable WebGL context can be created. The probe context is
 * released immediately so it does not count against the browser's context limit.
 */
export function detectWebGL(doc: Document | undefined = typeof document !== 'undefined' ? document : undefined): boolean {
  if (!doc) return false;
  try {
    const canvas = doc.createElement('canvas');
    const gl =
      (canvas.getContext('webgl2') as WebGL2RenderingContext | null) ??
      (canvas.getContext('webgl') as WebGLRenderingContext | null);
    if (!gl) return false;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return true;
  } catch {
    return false;
  }
}

/**
 * - webgl: the animated particle sculpture.
 * - still: one WebGL frame, no animation loop (reduced motion / "Reduced" graphics).
 * - fallback: the SVG rendition, when WebGL is unavailable or has failed.
 */
export type SculptureRenderMode = 'webgl' | 'still' | 'fallback';

/** Decides how the sculpture renders. Primary features never depend on this. */
export function chooseSculptureRenderMode(opts: {
  webglAvailable: boolean;
  reducedMotion: boolean;
  quality: GraphicsQuality;
  webglFailed: boolean;
}): SculptureRenderMode {
  if (!opts.webglAvailable || opts.webglFailed) return 'fallback';
  if (opts.quality === 'reduced' || opts.reducedMotion) return 'still';
  return 'webgl';
}
