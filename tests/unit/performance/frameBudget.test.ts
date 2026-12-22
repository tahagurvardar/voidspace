import { describe, expect, it } from 'vitest';
import { FrameBudget } from '@/lib/utils/frameBudget';
import { canvasDpr, canvasFrameRate } from '@/lib/graphics/quality';

describe('decorative render budgets', () => {
  it('gives lite, reduced and reduced-motion canvas effects a bounded workload', () => {
    expect(canvasFrameRate('lite', false)).toBe(30);
    expect(canvasFrameRate('reduced', false)).toBe(20);
    expect(canvasFrameRate('cinematic', true)).toBe(20);
    expect(canvasFrameRate('auto', false)).toBe(40);
    expect(canvasFrameRate('cinematic', false)).toBe(60);
    expect(canvasDpr('auto', 2)).toBe(1.25);
    expect(canvasDpr('lite', 2)).toBe(1);
    expect(canvasDpr('standard', 2)).toBe(1.5);
    expect(canvasDpr('cinematic', 1.5)).toBe(1.5);
  });
  it.each([24, 30, 40, 60])('tracks %i FPS without refresh-rate or timer drift', (fps) => {
    const gate = new FrameBudget();
    let frames = 0;
    let elapsed = 0;
    for (let i = 0; i < 600; i++) {
      const dt = gate.step(i * 1000 / 60, fps);
      if (dt !== null) {
        frames++;
        elapsed += dt;
      }
    }
    expect(frames).toBeGreaterThanOrEqual(fps * 10 - 1);
    expect(frames).toBeLessThanOrEqual(fps * 10 + 1);
    expect(elapsed).toBeCloseTo(10, 1);
  });
  it('drops catch-up frames, clamps elapsed time and restarts after a tab pause', () => {
    const gate = new FrameBudget();
    expect(gate.step(0, 30)).toBe(1 / 30);
    expect(gate.step(16, 30)).toBeNull();
    expect(gate.step(10000, 30)).toBe(0.1);
    expect(gate.step(10001, 30)).toBeNull();
    gate.reset();
    expect(gate.step(90000, 30)).toBe(1 / 30);
    expect(gate.step(90001, 15)).toBe(1 / 15);
  });
});
