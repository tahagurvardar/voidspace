import { describe, expect, it } from 'vitest';
import type { Thought } from '@/types';
import { CLUSTER_ORDER, SpatialGrid, layoutGalaxy, neighborInDirection } from '@/features/galaxy/galaxyLayout';

const T = 1_760_000_000_000;
const make = (n: number, offset = 0): Thought[] =>
  Array.from({ length: n }, (_, i) => ({
    id: `t${i + offset}`,
    content: `thought ${i + offset}`,
    category: (['idea', 'task', 'note', 'feeling', null] as const)[(i + offset) % 5]!,
    createdAt: T + (i + offset) * 1000,
    updatedAt: T + (i + offset) * 1000,
  }));

describe('galaxy layout', () => {
  it('is deterministic and independent of input order', () => {
    const thoughts = make(60);
    const a = layoutGalaxy(thoughts);
    const b = layoutGalaxy([...thoughts].reverse());
    for (const n of a.nodes) expect(b.byId.get(n.id)).toEqual(n);
  });

  it('groups thoughts into one cluster per category, with uncategorised in the centre', () => {
    const layout = layoutGalaxy(make(50));
    expect(layout.clusters.map((c) => c.id)).toEqual(CLUSTER_ORDER);
    const none = layout.clusters.find((c) => c.id === 'none')!;
    expect(none.x).toBe(0);
    expect(none.y).toBe(0);
    for (const c of layout.clusters) expect(c.count).toBe(10);
    // Every star is nearer its own cluster centre than any other centre.
    for (const n of layout.nodes) {
      const own = layout.clusters.find((c) => c.id === n.cluster)!;
      const dOwn = Math.hypot(n.x - own.x, n.y - own.y);
      for (const c of layout.clusters) if (c.id !== n.cluster) expect(dOwn).toBeLessThan(Math.hypot(n.x - c.x, n.y - c.y));
    }
  });

  it('a newly saved thought never moves the existing stars of its cluster', () => {
    const base = make(40);
    const before = layoutGalaxy(base);
    const after = layoutGalaxy([...base, ...make(1, 40)]);
    for (const n of before.nodes) {
      const m = after.byId.get(n.id)!;
      if (m.cluster === 'none' || n.cluster === 'none') continue;
      // Category clusters only move as a whole when the ring grows; relative positions are preserved.
      const own = before.clusters.find((c) => c.id === n.cluster)!;
      const ownAfter = after.clusters.find((c) => c.id === n.cluster)!;
      expect(m.x - ownAfter.x).toBeCloseTo(n.x - own.x, 9);
      expect(m.y - ownAfter.y).toBeCloseTo(n.y - own.y, 9);
    }
  });

  it('favourites shine larger', () => {
    const [plain] = make(1);
    const fav = { ...plain!, id: 'fav', favorite: true };
    const layout = layoutGalaxy([plain!, fav]);
    expect(layout.byId.get('fav')!.r).toBeGreaterThan(layout.byId.get(plain!.id)!.r);
  });

  it('handles an empty archive and 5000 thoughts', () => {
    expect(layoutGalaxy([]).nodes).toHaveLength(0);
    const big = layoutGalaxy(make(5000));
    expect(big.nodes).toHaveLength(5000);
    expect(Number.isFinite(big.bounds.maxX - big.bounds.minX)).toBe(true);
  });
});

describe('spatial index and keyboard navigation', () => {
  const layout = layoutGalaxy(make(500));

  it('finds the same nearest star as a brute-force search', () => {
    for (const [x, y] of [
      [0, 0],
      [120, -40],
      [-300, 200],
    ] as const) {
      const brute = [...layout.nodes].sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0]!;
      expect(layout.index.nearest(x, y, 10_000)?.id).toBe(brute.id);
    }
  });

  it('respects the search radius and filters', () => {
    const grid = new SpatialGrid([{ id: 'a', x: 0, y: 0, r: 2, cluster: 'idea', favorite: false, createdAt: 0 }]);
    expect(grid.nearest(30, 0, 20)).toBeNull();
    expect(grid.nearest(10, 0, 20)?.id).toBe('a');
    expect(grid.nearest(10, 0, 20, () => false)).toBeNull();
    // An unbounded radius terminates and still finds the star.
    expect(grid.nearest(5000, -5000, Infinity)?.id).toBe('a');
    expect(new SpatialGrid([]).nearest(0, 0, Infinity)).toBeNull();
  });

  it('moves in the requested direction', () => {
    const from = layout.nodes[0]!;
    for (const dir of ['left', 'right', 'up', 'down'] as const) {
      const next = neighborInDirection(from, layout.nodes, dir);
      if (!next) continue;
      if (dir === 'left') expect(next.x).toBeLessThan(from.x);
      if (dir === 'right') expect(next.x).toBeGreaterThan(from.x);
      if (dir === 'up') expect(next.y).toBeLessThan(from.y);
      if (dir === 'down') expect(next.y).toBeGreaterThan(from.y);
    }
  });
});
