import {
  clusterOfNode,
  groupOrigin,
  isSql,
  type NodeId,
  type Position,
  type ReadonlySimNode,
  type ReadonlySimState,
} from '../../sim';
import { NODE_HEIGHT, NODE_WIDTH } from './nodeSize';

/**
 * Where the members of a cluster group go (D097), so the cluster lines between them can be seen
 * when expanded. Elasticsearch nodes, all connected to each other (D090), sit on a ring with the
 * master on top: a triangle, a square, a pentagon... A SQL cluster's lines form a star from its
 * primary (D031), so the primary sits on the left and its replicas fan out on its right, away from
 * the app wires coming in from the left. Pure: the caller dispatches the moves.
 */

/** Space kept between two members' cards. */
const GAP = 40;

interface Center {
  readonly id: NodeId;
  readonly x: number;
  readonly y: number;
}

/** True when no two cards overlap, with GAP between them. */
function apart(centers: readonly Center[]): boolean {
  for (let i = 0; i < centers.length; i++) {
    for (let j = i + 1; j < centers.length; j++) {
      const a = centers[i] as Center;
      const b = centers[j] as Center;
      if (Math.abs(a.x - b.x) < NODE_WIDTH + GAP && Math.abs(a.y - b.y) < NODE_HEIGHT + GAP) return false;
    }
  }
  return true;
}

/** The smallest radius, in steps of 10, at which `place` puts no two cards on each other. */
function fit(place: (radius: number) => Center[]): Center[] {
  for (let radius = 60; radius < 5000; radius += 10) {
    const centers = place(radius);
    if (apart(centers)) return centers;
  }
  return place(5000);
}

/** Evenly on a circle, the first on top (two nodes: side by side). */
function ring(ids: readonly NodeId[]): Center[] {
  const start = ids.length === 2 ? Math.PI : -Math.PI / 2;
  return fit((radius) =>
    ids.map((id, i) => {
      const angle = start + (2 * Math.PI * i) / ids.length;
      return { id, x: radius * Math.cos(angle), y: radius * Math.sin(angle) };
    }),
  );
}

/** The leader at the center, the others on an arc on its right, spread evenly between top and bottom. */
function fan(leader: NodeId, others: readonly NodeId[]): Center[] {
  return fit((radius) => [
    { id: leader, x: 0, y: 0 },
    ...others.map((id, i) => {
      const angle = -Math.PI / 2 + (Math.PI * (i + 1)) / (others.length + 1);
      return { id, x: radius * Math.cos(angle), y: radius * Math.sin(angle) };
    }),
  ]);
}

function isLeader(state: ReadonlySimState, node: ReadonlySimNode): boolean {
  if (isSql(node)) return node.role === 'primary';
  if (node.type === 'elasticsearch') return state.searchClusters.get(node.cluster)?.master === node.id;
  return false;
}

/**
 * New positions for a cluster group's members, keeping the group's top-left corner where it is;
 * null when they aren't cluster nodes (other groups keep their column, D063).
 */
export function clusterLayout(
  state: ReadonlySimState,
  members: readonly NodeId[],
): Map<NodeId, Position> | null {
  const nodes = members.flatMap((id) => {
    const node = state.nodes.get(id);
    return node ? [node] : [];
  });
  const first = nodes[0];
  if (nodes.length < 2 || !first || clusterOfNode(first) === null) return null;
  const leader = nodes.find((node) => isLeader(state, node));
  const others = nodes.filter((node) => node !== leader).map((node) => node.id);
  const centers =
    first.type === 'elasticsearch'
      ? ring(leader ? [leader.id, ...others] : others)
      : leader
        ? fan(leader.id, others)
        : ring(others);
  const origin = groupOrigin(state, members);
  const left = Math.min(...centers.map((c) => c.x));
  const top = Math.min(...centers.map((c) => c.y));
  return new Map(
    centers.map((c) => [c.id, { x: Math.round(origin.x + c.x - left), y: Math.round(origin.y + c.y - top) }]),
  );
}
