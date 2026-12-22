import type { Thought, ThoughtCategory } from '@/types';
import { hashString } from '@/lib/utils/hash';

/**
 * Deterministic galaxy layout.
 *
 * Grouping (documented, never arbitrary):
 * - Each category is one cluster; uncategorised thoughts form a central cluster.
 * - Inside a cluster, thoughts sit on a golden-angle (sunflower) spiral ordered
 *   by creation time: the oldest thought is the cluster's core and newer ones
 *   grow outward, so saving a thought never moves the existing stars.
 * - A per-thought hash adds a small, stable jitter so the spiral reads as a
 *   natural star field rather than a pattern.
 * - Lines are drawn only for relationships the user created (see `thoughtEdges`).
 *
 * Units are world units (≈ CSS px at zoom 1). Layout is O(n log n) for the sort
 * and O(n) otherwise; the result is indexed in a uniform grid for O(1)-ish hit tests.
 */

export type ClusterId = ThoughtCategory | 'none';

export interface GalaxyNode {
  id: string;
  x: number;
  y: number;
  /** Visual radius at zoom 1. */
  r: number;
  cluster: ClusterId;
  favorite: boolean;
  createdAt: number;
}

export interface GalaxyCluster {
  id: ClusterId;
  label: string;
  x: number;
  y: number;
  radius: number;
  count: number;
}

export interface GalaxyLayout {
  nodes: GalaxyNode[];
  byId: Map<string, GalaxyNode>;
  clusters: GalaxyCluster[];
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
  index: SpatialGrid;
}

export const CLUSTER_ORDER: readonly ClusterId[] = ['idea', 'task', 'note', 'feeling', 'none'];
export const CLUSTER_LABEL: Record<ClusterId, string> = {
  idea: 'Ideas',
  task: 'Tasks',
  feeling: 'Feelings',
  note: 'Notes',
  none: 'Unsorted',
};
/** Ring angles (radians) for the four category clusters; "none" sits in the centre. */
const CLUSTER_ANGLE: Record<Exclude<ClusterId, 'none'>, number> = {
  idea: -Math.PI * 0.78,
  task: -Math.PI * 0.12,
  note: Math.PI * 0.3,
  feeling: Math.PI * 0.86,
};

export const STAR_SPACING = 15;
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

function clusterOf(t: Thought): ClusterId {
  return t.category ?? 'none';
}

export function clusterRadius(count: number): number {
  return STAR_SPACING * Math.sqrt(Math.max(1, count)) + 24;
}

export function layoutGalaxy(thoughts: readonly Thought[]): GalaxyLayout {
  const groups = new Map<ClusterId, Thought[]>();
  for (const id of CLUSTER_ORDER) groups.set(id, []);
  for (const t of thoughts) groups.get(clusterOf(t))!.push(t);
  for (const list of groups.values()) list.sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1));

  // Ring radius keeps the largest cluster clear of the central one.
  const radii = new Map<ClusterId, number>();
  for (const [id, list] of groups) radii.set(id, list.length ? clusterRadius(list.length) : 0);
  const centre = radii.get('none') ?? 0;
  const largest = Math.max(0, ...CLUSTER_ORDER.filter((c) => c !== 'none').map((c) => radii.get(c) ?? 0));
  const ring = Math.max(130, centre + largest + 50, largest * 1.35 + 30);

  const nodes: GalaxyNode[] = [];
  const clusters: GalaxyCluster[] = [];
  for (const id of CLUSTER_ORDER) {
    const list = groups.get(id)!;
    if (!list.length) continue;
    const angle = id === 'none' ? 0 : CLUSTER_ANGLE[id];
    const cx = id === 'none' ? 0 : Math.cos(angle) * ring * 1.15;
    const cy = id === 'none' ? 0 : Math.sin(angle) * ring * 0.85;
    clusters.push({ id, label: CLUSTER_LABEL[id], x: cx, y: cy, radius: radii.get(id)!, count: list.length });
    list.forEach((t, k) => {
      const h = hashString(t.id);
      const jitterA = (((h & 0xffff) / 0xffff) - 0.5) * 0.9;
      const jitterR = ((h >>> 16) / 0xffff - 0.5) * STAR_SPACING * 0.55;
      const radius = STAR_SPACING * Math.sqrt(k + 0.6) + jitterR;
      const theta = k * GOLDEN_ANGLE + jitterA + angle;
      const lengthBoost = Math.min(1.4, t.content.length / 320);
      nodes.push({
        id: t.id,
        x: cx + Math.cos(theta) * radius,
        y: cy + Math.sin(theta) * radius * 0.92,
        r: (2.1 + lengthBoost) * (t.favorite ? 1.55 : 1),
        cluster: id,
        favorite: !!t.favorite,
        createdAt: t.createdAt,
      });
    });
  }

  const bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const n of nodes) {
    bounds.minX = Math.min(bounds.minX, n.x);
    bounds.minY = Math.min(bounds.minY, n.y);
    bounds.maxX = Math.max(bounds.maxX, n.x);
    bounds.maxY = Math.max(bounds.maxY, n.y);
  }
  if (!nodes.length) Object.assign(bounds, { minX: -100, minY: -100, maxX: 100, maxY: 100 });

  return { nodes, byId: new Map(nodes.map((n) => [n.id, n])), clusters, bounds, index: new SpatialGrid(nodes) };
}

/** Uniform grid over node positions for nearest-star queries. */
export class SpatialGrid {
  private cells = new Map<string, GalaxyNode[]>();
  private extent = { minX: 0, maxX: -1, minY: 0, maxY: -1 };
  constructor(
    nodes: readonly GalaxyNode[],
    readonly cell = 40,
  ) {
    const e = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity };
    for (const n of nodes) {
      const gx = Math.floor(n.x / cell);
      const gy = Math.floor(n.y / cell);
      e.minX = Math.min(e.minX, gx);
      e.maxX = Math.max(e.maxX, gx);
      e.minY = Math.min(e.minY, gy);
      e.maxY = Math.max(e.maxY, gy);
      const key = this.key(gx, gy);
      const bucket = this.cells.get(key);
      if (bucket) bucket.push(n);
      else this.cells.set(key, [n]);
    }
    if (nodes.length) this.extent = e;
  }

  private key(cx: number, cy: number) {
    return `${cx},${cy}`;
  }

  /** Nearest node within `maxDist` world units that passes `accept`, or null. */
  nearest(x: number, y: number, maxDist: number, accept: (n: GalaxyNode) => boolean = () => true): GalaxyNode | null {
    const span = Math.ceil(maxDist / this.cell);
    const cx = Math.floor(x / this.cell);
    const cy = Math.floor(y / this.cell);
    let best: GalaxyNode | null = null;
    let bestD = maxDist * maxDist;
    // Clamp to occupied cells so an unbounded radius (keyboard start) stays finite.
    const e = this.extent;
    const x0 = Math.max(cx - span, e.minX);
    const x1 = Math.min(cx + span, e.maxX);
    const y0 = Math.max(cy - span, e.minY);
    const y1 = Math.min(cy + span, e.maxY);
    for (let gx = x0; gx <= x1; gx++) {
      for (let gy = y0; gy <= y1; gy++) {
        const bucket = this.cells.get(this.key(gx, gy));
        if (!bucket) continue;
        for (const n of bucket) {
          const d = (n.x - x) ** 2 + (n.y - y) ** 2;
          if (d <= bestD && accept(n)) {
            bestD = d;
            best = n;
          }
        }
      }
    }
    return best;
  }
}

export type Direction = 'up' | 'down' | 'left' | 'right';

/**
 * Keyboard navigation: the closest candidate in the given direction, scored by
 * distance with a penalty for lateral offset. Linear in the candidate count,
 * which the caller bounds to the visible/matching set.
 */
export function neighborInDirection(from: GalaxyNode, candidates: readonly GalaxyNode[], dir: Direction): GalaxyNode | null {
  let best: GalaxyNode | null = null;
  let bestScore = Infinity;
  for (const n of candidates) {
    if (n.id === from.id) continue;
    const dx = n.x - from.x;
    const dy = n.y - from.y;
    const along = dir === 'left' ? -dx : dir === 'right' ? dx : dir === 'up' ? -dy : dy;
    const across = dir === 'left' || dir === 'right' ? Math.abs(dy) : Math.abs(dx);
    if (along <= 0) continue;
    const score = along + across * 2.2;
    if (score < bestScore) {
      bestScore = score;
      best = n;
    }
  }
  return best;
}
