import {
  canUnlock,
  isUnlocked,
  TECH_ROOT,
  TECH_TREE,
  type ReadonlySimState,
  type TechEntry,
  type TechTheme,
} from '../../sim';
import { pointsText } from './techPointsPresenter';

/**
 * The tech tab (D161 to D163): the global tech tree drawn radially (D162). The root sits at the
 * center, each theme takes a wedge of the circle sized by how many upgrades it holds, each entry
 * sits on its tier's ring (D165), and a parent sits centered on its children's angles. A fixed
 * force layout then pushes boxes apart (D165): always the same picture, never animated.
 */

/** What the player sees of an entry: unlocked, can be unlocked now, waits on its parent, or not designed yet. */
export type TechState = 'unlocked' | 'available' | 'locked' | 'planned';

export interface TechNodeView {
  readonly id: string;
  readonly parentId: string | null;
  readonly name: string;
  readonly description: string;
  readonly theme: TechTheme | null;
  readonly state: TechState;
  /** Its price in tech points (D176), and whether the player has them. */
  readonly price: number;
  readonly affordable: boolean;
  /** Its center, in tree units (pixels at zoom 1), the root at 0, 0. */
  readonly x: number;
  readonly y: number;
  /** Its angle in radians and its distance from the root, for curved links. */
  readonly angle: number;
  readonly radius: number;
  /** Its ring (D165): an entry on its parent's ring links to it sideways. */
  readonly tier: number;
}

export interface TechTreeView {
  readonly nodes: readonly TechNodeView[];
  /** Radius of each ring in use, tier 1 outwards. */
  readonly rings: readonly number[];
}

export interface TechTreeOptions {
  /** Show only what's unlocked and the next step of each branch (D163, an option to try). */
  readonly onlyNext: boolean;
}

/** Ring radius per tier (D165): wide enough for the usual spacing; the force layout does the rest. */
export const TECH_RINGS = [0, 280, 440, 590, 730, 870, 1010] as const;
/** A tech box's size at full zoom. */
export const TECH_BOX = { width: 172, height: 46 } as const;
/** The least share of the circle a theme gets, in leaves, so a small theme keeps room. */
const MIN_THEME_WEIGHT = 2.2;
/** The force layout (D165): a fixed number of steps, so the result never changes. */
const LAYOUT = {
  steps: 300,
  /** Final steps that only push boxes apart, so none overlap at the end. */
  settleSteps: 60,
  gap: 16,
  /** Room between an entry and its parent on the same ring, so the link between them shows. */
  sideGap: 70,
  /** Share of the distance to its ring an entry moves back each step. */
  ringPull: 0.15,
  /** Share of the angle to its place in the wedge an entry turns back each step. */
  anglePull: 0.04,
} as const;

/** The radius of a tier's ring: past the listed rings, 140 px apart. */
export function ringRadius(tier: number): number {
  const last = TECH_RINGS.length - 1;
  return tier <= last ? (TECH_RINGS[tier] ?? 0) : (TECH_RINGS[last] ?? 0) + 140 * (tier - last);
}

const CHILDREN = new Map<string, TechEntry[]>();
for (const tech of TECH_TREE) {
  if (tech.parent === null) continue;
  CHILDREN.set(tech.parent, [...(CHILDREN.get(tech.parent) ?? []), tech]);
}

export function techStateOf(state: ReadonlySimState, tech: TechEntry): TechState {
  if (isUnlocked(state, tech.id)) return 'unlocked';
  if (tech.status === 'planned') return 'planned';
  return canUnlock(state, tech.id).ok ? 'available' : 'locked';
}

export function presentTechTree(state: ReadonlySimState, options: TechTreeOptions): TechTreeView {
  const visible = (tech: TechEntry): boolean =>
    !options.onlyNext ||
    isUnlocked(state, tech.id) ||
    (tech.parent !== null && isUnlocked(state, tech.parent));
  const children = (id: string) => (CHILDREN.get(id) ?? []).filter(visible);
  // An entry beside its parent on one ring (D165) needs room on that ring too: it counts one
  // more leaf, so its branch gets a wider slice of the wedge.
  const leaves = (tech: TechEntry): number => {
    const kids = children(tech.id);
    const own = kids.length === 0 ? 1 : kids.reduce((sum, kid) => sum + leaves(kid), 0);
    const parentTier = TECH_TREE.find((other) => other.id === tech.parent)?.tier;
    return parentTier === tech.tier ? own + 1 : own;
  };
  const placed: { tech: TechEntry; angle: number }[] = [];
  const place = (tech: TechEntry, from: number, to: number, angle = (from + to) / 2) => {
    const kids = children(tech.id);
    placed.push({ tech, angle });
    // Each child gets a slice of its parent's wedge sized by its own leaves: the parent ends up
    // centered on its children.
    const total = kids.reduce((sum, kid) => sum + leaves(kid), 0);
    let start = from;
    let outward = false;
    for (const kid of kids) {
      const width = ((to - from) * leaves(kid)) / total;
      if (kid.tier === tech.tier) {
        // Beside its parent: one box and the link's room away along the ring, on its side.
        const step = (TECH_BOX.width + LAYOUT.sideGap) / ringRadius(tech.tier);
        place(kid, start, start + width, angle + (outward ? step : -step));
      } else {
        outward = true;
        place(kid, start, start + width);
      }
      start += width;
    }
  };

  const root = TECH_TREE.find((tech) => tech.id === TECH_ROOT);
  if (!root) return { nodes: [], rings: [] };
  const themes = children(root.id);
  const weight = (tech: TechEntry) => Math.max(leaves(tech), MIN_THEME_WEIGHT);
  const total = themes.reduce((sum, theme) => sum + weight(theme), 0);
  // The first theme sits at the top, the others clockwise.
  const first = themes[0];
  let start = -Math.PI / 2 - (first ? (Math.PI * weight(first)) / total : 0);
  for (const theme of themes) {
    const width = (2 * Math.PI * weight(theme)) / total;
    place(theme, start, start + width);
    start += width;
  }

  const positions = settledPositions(
    placed.map(({ tech, angle }) => ({ id: tech.id, parent: tech.parent, tier: tech.tier, angle })),
  );
  const nodes: TechNodeView[] = [
    {
      id: root.id,
      parentId: null,
      name: root.name,
      description: root.description,
      theme: null,
      state: 'unlocked',
      price: 0,
      affordable: false,
      x: 0,
      y: 0,
      angle: 0,
      radius: 0,
      tier: 0,
    },
  ];
  placed.forEach(({ tech }, k) => {
    const { x, y } = positions[k] ?? { x: 0, y: 0 };
    nodes.push({
      id: tech.id,
      parentId: tech.parent,
      name: tech.name,
      description: tech.description,
      theme: tech.theme,
      state: techStateOf(state, tech),
      price: tech.price,
      affordable: state.techPoints >= tech.price,
      x,
      y,
      angle: Math.atan2(y, x),
      radius: Math.hypot(x, y),
      tier: tech.tier,
    });
  });
  const deepest = Math.max(0, ...placed.map(({ tech }) => tech.tier));
  const rings = Array.from({ length: deepest }, (_, k) => ringRadius(k + 1));
  return { nodes, rings };
}

interface Seed {
  readonly id: string;
  readonly parent: string | null;
  readonly tier: number;
  readonly angle: number;
}

const settledCache = new Map<string, readonly { x: number; y: number }[]>();

/**
 * The force layout (D165). Each entry starts on its ring at its place in its theme's wedge. Then,
 * for a fixed number of steps, boxes that overlap push each other apart, and each entry is pulled
 * back to its ring and toward its angle. No randomness: the same entries always settle to the
 * same positions, computed once per set of visible entries.
 */
function settledPositions(seeds: readonly Seed[]): readonly { x: number; y: number }[] {
  const key = seeds.map((seed) => seed.id).join(',');
  const cached = settledCache.get(key);
  if (cached) return cached;
  const points = seeds.map((seed) => ({
    x: ringRadius(seed.tier) * Math.cos(seed.angle),
    y: ringRadius(seed.tier) * Math.sin(seed.angle),
  }));
  // An entry beside its parent on one ring keeps room for the link between them.
  const index = new Map(seeds.map((seed, k) => [seed.id, k]));
  const sideBySide = new Set<string>();
  seeds.forEach((seed, k) => {
    const parent = seed.parent === null ? undefined : index.get(seed.parent);
    if (parent !== undefined && seeds[parent]?.tier === seed.tier) {
      sideBySide.add(`${Math.min(k, parent)},${Math.max(k, parent)}`);
    }
  });
  for (let step = 0; step < LAYOUT.steps + LAYOUT.settleSteps; step++) {
    if (step < LAYOUT.steps) {
      seeds.forEach((seed, k) => {
        const point = points[k];
        if (point) pullHome(point, ringRadius(seed.tier), seed.angle);
      });
    }
    pushApart(points, sideBySide);
  }
  const settled = points.map(({ x, y }) => ({ x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 }));
  if (settledCache.size > 20) settledCache.clear();
  settledCache.set(key, settled);
  return settled;
}

/** Back toward its ring and its angle in the wedge. */
function pullHome(point: { x: number; y: number }, ring: number, home: number): void {
  const radius = Math.hypot(point.x, point.y);
  const angle = Math.atan2(point.y, point.x);
  let turn = home - angle;
  while (turn > Math.PI) turn -= 2 * Math.PI;
  while (turn < -Math.PI) turn += 2 * Math.PI;
  const nextRadius = radius + (ring - radius) * LAYOUT.ringPull;
  const nextAngle = angle + turn * LAYOUT.anglePull;
  point.x = nextRadius * Math.cos(nextAngle);
  point.y = nextRadius * Math.sin(nextAngle);
}

/** Two overlapping boxes move apart, half each, along the axis where they overlap least. */
function pushApart(points: { x: number; y: number }[], sideBySide: ReadonlySet<string>): void {
  for (let i = 0; i < points.length; i++) {
    for (let j = i + 1; j < points.length; j++) {
      const a = points[i];
      const b = points[j];
      if (!a || !b) continue;
      const gap = sideBySide.has(`${i},${j}`) ? LAYOUT.sideGap : LAYOUT.gap;
      const width = TECH_BOX.width + gap;
      const height = TECH_BOX.height + gap;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const overlapX = width - Math.abs(dx);
      const overlapY = height - Math.abs(dy);
      if (overlapX <= 0 || overlapY <= 0) continue;
      if (overlapX * height < overlapY * width) {
        const shift = (overlapX / 2) * (dx < 0 ? -1 : 1);
        a.x -= shift;
        b.x += shift;
      } else {
        const shift = (overlapY / 2) * (dy < 0 ? -1 : 1);
        a.y -= shift;
        b.y += shift;
      }
    }
  }
}

/**
 * The link from a parent to its child: it leaves the parent along the parent's angle and reaches
 * the child along the child's, so links fan out like branches (D162).
 */
export function techLinkPath(parent: TechNodeView, child: TechNodeView): string {
  const r = (value: number) => Math.round(value * 10) / 10;
  if (child.tier === parent.tier) {
    // Beside its parent on one ring (D165): a short arc along the ring.
    const radius = (parent.radius + child.radius) / 2;
    let turn = child.angle - parent.angle;
    while (turn > Math.PI) turn -= 2 * Math.PI;
    while (turn < -Math.PI) turn += 2 * Math.PI;
    return `M${r(parent.x)},${r(parent.y)} A${r(radius)},${r(radius)} 0 0 ${turn > 0 ? 1 : 0} ${r(child.x)},${r(child.y)}`;
  }
  const middle = (parent.radius + child.radius) / 2;
  const from = parent.radius === 0 ? child.angle : parent.angle;
  const c1x = middle * Math.cos(from);
  const c1y = middle * Math.sin(from);
  const c2x = middle * Math.cos(child.angle);
  const c2y = middle * Math.sin(child.angle);
  return `M${r(parent.x)},${r(parent.y)} C${r(c1x)},${r(c1y)} ${r(c2x)},${r(c2y)} ${r(child.x)},${r(child.y)}`;
}

/** The words under an entry's name: an upgrade within reach shows its price (D176). */
export function techStateLabel({ state, price }: Pick<TechNodeView, 'state' | 'price'>): string {
  switch (state) {
    case 'unlocked':
      return 'Unlocked';
    case 'available':
      return pointsText(price);
    case 'locked':
      return 'Locked';
    case 'planned':
      return 'Planned';
  }
}

/** Each theme's color, close to the components it is about. */
export const TECH_THEME_COLOR: Readonly<Record<TechTheme, string>> = {
  vms: '#60a5fa',
  rollouts: '#c084fc',
  loadBalancer: '#2dd4bf',
  cache: '#f87171',
  search: '#fec514',
  databases: '#fb923c',
  observability: '#a3e635',
  groups: '#f472b6',
};

export const TECH_THEME_NAME: Readonly<Record<TechTheme, string>> = {
  vms: 'VMs',
  rollouts: 'Rollouts',
  loadBalancer: 'Load balancer',
  cache: 'Cache',
  search: 'Search',
  databases: 'Databases',
  observability: 'Observability',
  groups: 'Groups',
};

/** An entry's card: its gap to the box, its CSS width, and room for its tallest content, in pixels. */
export const TECH_CARD = { gap: 14, width: 300, height: 170 } as const;

/**
 * The CSS transform that puts an entry's card just right of its box, like a component's (D018): it
 * follows pan and zoom at a constant size, and opens on the left when it doesn't fit on the right.
 * Near the bottom it grows upward from the box's bottom edge, so its button stays in view.
 * `camera` is where the root is, from the pane's center.
 */
export function techCardTransform(
  node: Pick<TechNodeView, 'x' | 'y'>,
  camera: { readonly x: number; readonly y: number; readonly zoom: number },
  pane: { readonly width: number; readonly height: number },
): string {
  const centerX = pane.width / 2 + camera.x + node.x * camera.zoom;
  const centerY = pane.height / 2 + camera.y + node.y * camera.zoom;
  const halfWidth = (TECH_BOX.width / 2) * camera.zoom;
  const halfHeight = (TECH_BOX.height / 2) * camera.zoom;
  const right = centerX + halfWidth + TECH_CARD.gap;
  const onRight = right + TECH_CARD.width <= pane.width;
  const downward = centerY - halfHeight + TECH_CARD.height <= pane.height;
  const x = onRight ? right : centerX - halfWidth - TECH_CARD.gap;
  const y = downward ? centerY - halfHeight : centerY + halfHeight;
  return `translate(${x}px, ${y}px) translate(${onRight ? '0' : '-100%'}, ${downward ? '0' : '-100%'})`;
}

/** Room left around the fitted tree, in pixels: the toolbar and the legend float over it. */
const FIT_MARGIN = { x: 8, y: 52 } as const;

/** The camera that shows every entry in the pane, never magnified (D212). */
export function fitTechTree(
  nodes: readonly Pick<TechNodeView, 'x' | 'y'>[],
  pane: { readonly width: number; readonly height: number },
): { readonly x: number; readonly y: number; readonly zoom: number } {
  if (nodes.length === 0) return { x: 0, y: 0, zoom: 1 };
  const xs = nodes.map((node) => node.x);
  const ys = nodes.map((node) => node.y);
  const left = Math.min(...xs) - TECH_BOX.width / 2;
  const right = Math.max(...xs) + TECH_BOX.width / 2;
  const top = Math.min(...ys) - TECH_BOX.height / 2;
  const bottom = Math.max(...ys) + TECH_BOX.height / 2;
  const zoom = Math.min(
    1,
    Math.max(1, pane.width - 2 * FIT_MARGIN.x) / (right - left),
    Math.max(1, pane.height - 2 * FIT_MARGIN.y) / (bottom - top),
  );
  return { x: (-zoom * (left + right)) / 2, y: (-zoom * (top + bottom)) / 2, zoom };
}
