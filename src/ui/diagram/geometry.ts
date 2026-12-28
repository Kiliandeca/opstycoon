import {
  getDefinition,
  hasEdge,
  nodeOutputs,
  type DeepReadonly,
  type Packet,
  type Protocol,
  type ReadonlySimState,
  type ReplicationPacket,
} from '../../sim';
import { displayBoxOfNode, displayIndex } from './groupLayout';
import type { Rect } from './nodeSize';
import { wireCurve } from './wireCurve';

export { NODE_HEIGHT, NODE_WIDTH } from './nodeSize';

/** Width of a VM box in the infrastructure view (D039); new VMs are spaced by VM_GRID in the sim. */
export const VM_BOX_WIDTH = 220;
/** Corner radius, matching `--radius` in theme.css. */
export const NODE_RADIUS = 8;

/**
 * Port shape sizes (D023, D024), in pixels. Shapes of the same box size don't LOOK the same size:
 * a square fills its whole box and reads biggest, a circle or a triangle reads smaller. Designers
 * compensate optically (like type overshoot: round letters are drawn slightly taller than flat
 * ones). Google's Material icon keylines, for example, pair an 18 dp square with a 20 dp circle.
 *
 * Rule used here: **equal area**. Start from the square's side and give every shape the same
 * filled area. That gives circle diameter = 2s/√π ≈ 1.13 s (close to Material's 20/18 ≈ 1.11),
 * and an equilateral triangle with side = s·√(4/√3) ≈ 1.52 s and height ≈ 1.32 s.
 * Ports have no border, so the whole box is the visible fill and the math holds.
 * The triangle is centered on its centroid (2/3 of its height from the tip), not its box, so it
 * sits optically on the wire.
 *
 * To resize ports, change PORT_SQUARE_SIDE only; keep the other shapes derived from it.
 */
export const PORT_SQUARE_SIDE = 8;
export const PORT_CIRCLE_DIAMETER = (2 * PORT_SQUARE_SIDE) / Math.sqrt(Math.PI);
export const PORT_TRIANGLE_SIDE = PORT_SQUARE_SIDE * Math.sqrt(4 / Math.sqrt(3));
export const PORT_TRIANGLE_HEIGHT = (PORT_TRIANGLE_SIDE * Math.sqrt(3)) / 2;
/** Shift up so the triangle's centroid, not its box center, is on the port position. */
export const PORT_TRIANGLE_CENTROID_SHIFT = PORT_TRIANGLE_HEIGHT / 6;
/**
 * The diamond (replication port, D031) is the square turned 45°: same area by construction. Drawn
 * with a clip-path inside a box whose side is the square's diagonal, s·√2.
 */
export const PORT_DIAMOND_BOX = PORT_SQUARE_SIDE * Math.SQRT2;

export interface Point {
  x: number;
  y: number;
}

/**
 * Where each input and output sits on a node (D023). One input on the left, centered; outputs on
 * the right, one per protocol, spread evenly from top to bottom. Shared by the node handles and the
 * packet layer so wires and packets meet at the same spot.
 */

/** Vertical position of an output among the node's outputs (`nodeOutputs`), as a fraction of the node height. */
export function outputOffset(outputs: readonly Protocol[], protocol: Protocol): number {
  const index = Math.max(0, outputs.indexOf(protocol));
  return (index + 1) / (outputs.length + 1);
}

export const INPUT_OFFSET = 0.5;

export const outputPoint = (box: Rect, outputs: readonly Protocol[], protocol: Protocol): Point => ({
  x: box.x + box.width,
  y: box.y + box.height * outputOffset(outputs, protocol),
});

export const inputPoint = (box: Rect): Point => ({ x: box.x, y: box.y + box.height * INPUT_OFFSET });

/**
 * Where a line from this node's center toward `towards` crosses the node's border. Replication
 * lines end there (D031: floating ends, no port), so they meet each node on its closest side.
 */
export function borderPoint(box: Rect, towards: Point): Point {
  const center = boxCenter(box);
  const dx = towards.x - center.x;
  const dy = towards.y - center.y;
  if (dx === 0 && dy === 0) return center;
  const scale = Math.min(
    dx === 0 ? Infinity : box.width / 2 / Math.abs(dx),
    dy === 0 ? Infinity : box.height / 2 / Math.abs(dy),
  );
  return { x: center.x + dx * scale, y: center.y + dy * scale };
}

export const boxCenter = (box: Rect): Point => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });

/**
 * Start and end of a hop. Packets normally travel along a wire, from the source's output for the
 * target's protocol to the target's input (D023). A cache miss travels back along the wire
 * (target -> source), so it leaves from the input and enters at the output. A node in a collapsed
 * group is drawn as its stack (D066), so its packets go to and from the stack.
 */
export function hopEndpoints(
  state: ReadonlySimState,
  fromId: string,
  toId: string,
): { start: Point; end: Point; protocol: Protocol; reversed: boolean; straight?: boolean } | null {
  const from = state.nodes.get(fromId);
  const to = state.nodes.get(toId);
  if (!from || !to) return null;
  const index = displayIndex(state);
  const drawnAt = (node: typeof from): Rect => displayBoxOfNode(state, node);
  // Inside an Elasticsearch cluster, a hop goes straight across from border to border (D088).
  if (from.type === 'elasticsearch' && to.type === 'elasticsearch' && !hasEdge(state, fromId, toId)) {
    // Between two members of one collapsed group it's hidden, like the cluster line (D096).
    const stack = index.stackOf.get(from.id);
    if (stack !== undefined && stack === index.stackOf.get(to.id)) return null;
    const start = borderPoint(drawnAt(from), boxCenter(drawnAt(to)));
    const end = borderPoint(drawnAt(to), boxCenter(drawnAt(from)));
    return { start, end, protocol: 'elasticsearch', reversed: false, straight: true };
  }
  // A website only sends forward, even along a deleted record's ghost path (D041). A request sent
  // over a wire deleted since goes on along its dashed line (D197).
  const closing = [...state.closingEdges.values()].some(
    (edge) => edge.source === fromId && edge.target === toId,
  );
  if (from.type === 'website' || hasEdge(state, fromId, toId) || closing) {
    const protocol = getDefinition(to.type).input ?? 'http';
    return {
      start: outputPoint(drawnAt(from), nodeOutputs(state, from), protocol),
      end: inputPoint(drawnAt(to)),
      protocol,
      reversed: false,
    };
  }
  const protocol = getDefinition(from.type).input ?? 'http';
  return {
    start: inputPoint(drawnAt(from)),
    end: outputPoint(drawnAt(to), nodeOutputs(state, to), protocol),
    protocol,
    reversed: true,
  };
}

export function packetPoint(
  state: ReadonlySimState,
  packet: DeepReadonly<Packet>,
  curved: boolean,
): Point | null {
  const hop = hopEndpoints(state, packet.from, packet.to);
  if (!hop) return null;
  return wireCurve(hop.start, hop.end, curved && !hop.straight, hop.reversed).at(
    Math.min(1, packet.progress),
  );
}

/**
 * Where a replication packet is (D095): on the straight replication line between the primary and
 * the replica, from border to border, as LinkEdge draws it (D031).
 */
export function replicationPoint(
  state: ReadonlySimState,
  packet: DeepReadonly<Pick<ReplicationPacket, 'from' | 'to' | 'progress'>>,
): Point | null {
  const from = state.nodes.get(packet.from);
  const to = state.nodes.get(packet.to);
  if (!from || !to) return null;
  // Inside one collapsed group the line is hidden, and so are its packets (D096).
  const index = displayIndex(state);
  const fromStack = index.stackOf.get(from.id);
  if (fromStack !== undefined && fromStack === index.stackOf.get(to.id)) return null;
  const fromBox = displayBoxOfNode(state, from);
  const toBox = displayBoxOfNode(state, to);
  const start = borderPoint(fromBox, boxCenter(toBox));
  const end = borderPoint(toBox, boxCenter(fromBox));
  const t = Math.min(1, packet.progress);
  return { x: start.x + (end.x - start.x) * t, y: start.y + (end.y - start.y) * t };
}
