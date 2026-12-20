import { describe, expect, it } from 'vitest';
import { FrameBudget, canvasDpr, canvasFrameRate, coreFrameRate } from '@/lib/utils/frameBudget';

describe('decorative render budgets', () => {
  it('limits WebGL cadence when another animation or focus timer runs', () => {
    expect(coreFrameRate('auto', 'home', false)).toBe(30);
    expect(coreFrameRate('auto', 'explore', false)).toBe(20);
    expect(coreFrameRate('auto', 'focus', true)).toBe(15);
    expect(coreFrameRate('low', 'home', false)).toBe(24);
    expect(coreFrameRate('high', 'home', false)).toBe(60);
    expect(coreFrameRate('static', 'home', false)).toBe(0);
  });
  it('gives low, static and reduced-motion canvas effects a bounded workload', () => {
    expect(canvasFrameRate('low', false)).toBe(30);
    expect(canvasFrameRate('static', false)).toBe(30);
    expect(canvasFrameRate('high', true)).toBe(20);
    expect(canvasDpr('auto', 2)).toBe(1.25);
    expect(canvasDpr('low', 2)).toBe(1);
    expect(canvasDpr('high', 1.5)).toBe(1.5);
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
