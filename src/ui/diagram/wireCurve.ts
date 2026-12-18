import type { Point } from './geometry';

/**
 * The shape of a wire (D078): a straight line, or the same S-shaped Bézier curve as React Flow's
 * preview while dragging a new wire, as the player chooses in the Display menu. Wires, ghost paths
 * (D041), packets and busy-hop lines all use this one shape, so packets ride exactly on the wire.
 */

/** React Flow's default Bézier curvature (`getBezierPath`). */
const CURVATURE = 0.25;
/** Points sampled along a curve to measure it and move along it at a steady speed. */
const SAMPLES = 24;

export interface WireCurve {
  /** SVG path data. */
  readonly svg: string;
  /** Points along it, to draw it on a canvas. */
  readonly points: readonly Point[];
  /** Length in diagram pixels. */
  readonly length: number;
  /** The point at a fraction (0..1) of the length, so things move along it at a steady speed. */
  at(fraction: number): Point;
}

/**
 * The path of a wire between two ports; straight unless `curved`. Curved, it leaves an output port to the right and enters an input
 * port from the left, like React Flow's Bézier edge (Right source, Left target).
 * `reversed` is a hop that travels the wire backwards (a cache miss going back, D051): it starts
 * at the input and ends at the output, on the same curve.
 */
export function wireCurve(start: Point, end: Point, curved: boolean, reversed = false): WireCurve {
  if (!curved) return polyline([start, end], `M ${start.x},${start.y} L ${end.x},${end.y}`);
  const direction = reversed ? -1 : 1;
  const offset = controlOffset(direction * (end.x - start.x));
  const c1 = { x: start.x + direction * offset, y: start.y };
  const c2 = { x: end.x - direction * offset, y: end.y };
  const points: Point[] = [];
  for (let i = 0; i <= SAMPLES; i++) points.push(cubic(start, c1, c2, end, i / SAMPLES));
  return polyline(points, `M ${start.x},${start.y} C ${c1.x},${c1.y} ${c2.x},${c2.y} ${end.x},${end.y}`);
}

/** Same as React Flow's `calculateControlOffset`: half the gap, or a loop when going backwards. */
function controlOffset(distance: number): number {
  return distance >= 0 ? 0.5 * distance : CURVATURE * 25 * Math.sqrt(-distance);
}

function cubic(p0: Point, p1: Point, p2: Point, p3: Point, t: number): Point {
  const u = 1 - t;
  const a = u * u * u;
  const b = 3 * u * u * t;
  const c = 3 * u * t * t;
  const d = t * t * t;
  return { x: a * p0.x + b * p1.x + c * p2.x + d * p3.x, y: a * p0.y + b * p1.y + c * p2.y + d * p3.y };
}

function polyline(points: readonly Point[], svg: string): WireCurve {
  const lengths = [0];
  for (let i = 1; i < points.length; i++) {
    const previous = points[i - 1] as Point;
    const point = points[i] as Point;
    lengths.push((lengths[i - 1] as number) + Math.hypot(point.x - previous.x, point.y - previous.y));
  }
  const length = lengths[lengths.length - 1] as number;
  return {
    svg,
    points,
    length,
    at(fraction) {
      const first = points[0] as Point;
      if (length === 0) return { ...first };
      const target = Math.min(1, Math.max(0, fraction)) * length;
      let i = 1;
      while (i < lengths.length - 1 && (lengths[i] as number) < target) i++;
      const from = points[i - 1] as Point;
      const to = points[i] as Point;
      const segmentStart = lengths[i - 1] as number;
      const segment = (lengths[i] as number) - segmentStart;
      const t = segment === 0 ? 0 : (target - segmentStart) / segment;
      return { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
    },
  };
}
