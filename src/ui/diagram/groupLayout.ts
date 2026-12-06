import {
  groupOrigin,
  type GroupId,
  type NodeId,
  type Position,
  type ReadonlySimNode,
  type ReadonlySimState,
} from '../../sim';
import { NODE_HEIGHT, NODE_WIDTH } from './nodeSize';

/**
 * Where groups are drawn in the logical view (D066, D067). Pure: shared by the React Flow mapping,
 * the packet canvas and the drop logic, so stacks, frames, packets and drop targets line up.
 */

/** Offset of each card behind a collapsed group's front card (D066): up and to the right. */
export const STACK_OFFSET = 6;
/** At most this many cards behind the front one, whatever the member count (D066). */
export const STACK_BACK_CARDS = 2;
/** Space between an expanded group's frame and its members (D067). */
export const FRAME_PADDING = 18;
/** Height of the frame's header, with its name and collapse chevron. */
export const FRAME_HEADER = 26;
/** Vertical gap when a node joining a group is placed under the members. */
export const MEMBER_GAP = 36;

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface DisplayIndex {
  /** Collapsed group of each node drawn as part of a stack. */
  readonly stackOf: ReadonlyMap<NodeId, GroupId>;
  /** Where each collapsed group's front card is drawn. */
  readonly stackPositions: ReadonlyMap<GroupId, Position>;
}

let cache: { state: ReadonlySimState; revision: number; index: DisplayIndex } | null = null;

/** Which nodes are hidden in a stack, and where stacks are. Cached per revision (read every frame). */
export function displayIndex(state: ReadonlySimState): DisplayIndex {
  if (cache?.state === state && cache.revision === state.revision) return cache.index;
  const stackOf = new Map<NodeId, GroupId>();
  const stackPositions = new Map<GroupId, Position>();
  for (const group of state.groups.values()) {
    if (group.expanded) continue;
    for (const id of group.members) stackOf.set(id, group.id);
    stackPositions.set(group.id, groupOrigin(state, group.members));
  }
  const index = { stackOf, stackPositions };
  cache = { state, revision: state.revision, index };
  return index;
}

/** The diagram id a node is drawn as: its collapsed group, or itself. */
export function displayIdOf(state: ReadonlySimState, nodeId: NodeId): string {
  return displayIndex(state).stackOf.get(nodeId) ?? nodeId;
}

/** Position of a node as drawn: its stack's when it's in a collapsed group. */
export function displayPositionOfNode(state: ReadonlySimState, node: ReadonlySimNode): Position {
  const index = displayIndex(state);
  const stack = index.stackOf.get(node.id);
  return (stack === undefined ? undefined : index.stackPositions.get(stack)) ?? node.position;
}

/** The node a diagram id stands for: the node itself, or a group's first member. */
export function representative(state: ReadonlySimState, id: string): ReadonlySimNode | undefined {
  const group = state.groups.get(id);
  return state.nodes.get(group ? (group.members[0] ?? '') : id);
}

const nodeRect = (position: Position): Rect => ({
  x: position.x,
  y: position.y,
  width: NODE_WIDTH,
  height: NODE_HEIGHT,
});

/** Box around the given member positions. */
function membersBox(positions: readonly Position[]): Rect {
  const xs = positions.map((p) => p.x);
  const ys = positions.map((p) => p.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) + NODE_WIDTH - x, height: Math.max(...ys) + NODE_HEIGHT - y };
}

/**
 * Frame of an expanded group (D067): its members plus padding and a header. While a member is
 * dragged, `frozen` gives its position at the start of the drag, so the frame doesn't follow it
 * and dropping it outside reads as leaving (D070).
 */
export function frameRect(
  state: ReadonlySimState,
  group: { readonly members: readonly NodeId[] },
  frozen: { readonly nodeId: NodeId; readonly position: Position } | null = null,
): Rect {
  const positions = group.members.flatMap((id) => {
    if (frozen?.nodeId === id) return [frozen.position];
    const node = state.nodes.get(id);
    return node ? [node.position] : [];
  });
  const box = membersBox(positions.length ? positions : [{ x: 0, y: 0 }]);
  return {
    x: box.x - FRAME_PADDING,
    y: box.y - FRAME_PADDING - FRAME_HEADER,
    width: box.width + FRAME_PADDING * 2,
    height: box.height + FRAME_PADDING * 2 + FRAME_HEADER,
  };
}

/** Area a collapsed group's stack covers, back cards included. */
export function stackRect(position: Position, members: number): Rect {
  const back = Math.min(STACK_BACK_CARDS, members - 1) * STACK_OFFSET;
  return { x: position.x, y: position.y - back, width: NODE_WIDTH + back, height: NODE_HEIGHT + back };
}

export const contains = (rect: Rect, point: Position): boolean =>
  point.x >= rect.x && point.x <= rect.x + rect.width && point.y >= rect.y && point.y <= rect.y + rect.height;

/** Something a dragged node can be dropped on to group with it (D068, D069). */
export interface DropCandidate {
  /** A node id, or a group id for a stack or a frame. */
  readonly id: string;
  readonly kind: 'node' | 'stack' | 'frame';
  readonly rect: Rect;
}

/**
 * What lies under `point`, ignoring `ignore` (the dragged item and its own group). Nodes and stacks
 * come before frames, as they're drawn on top of them.
 */
export function dropCandidateAt(
  state: ReadonlySimState,
  point: Position,
  ignore: ReadonlySet<string>,
): DropCandidate | null {
  const index = displayIndex(state);
  for (const node of state.nodes.values()) {
    if (ignore.has(node.id) || index.stackOf.has(node.id)) continue;
    const rect = nodeRect(node.position);
    if (contains(rect, point)) return { id: node.id, kind: 'node', rect };
  }
  for (const [groupId, position] of index.stackPositions) {
    if (ignore.has(groupId)) continue;
    const rect = stackRect(position, state.groups.get(groupId)?.members.length ?? 1);
    if (contains(rect, point)) return { id: groupId, kind: 'stack', rect };
  }
  for (const group of state.groups.values()) {
    if (!group.expanded || ignore.has(group.id)) continue;
    const rect = frameRect(state, group);
    if (contains(rect, point)) return { id: group.id, kind: 'frame', rect };
  }
  return null;
}

/** Where a node joining a group goes: under its lowest member, aligned on the first (D069). */
export function slotUnder(state: ReadonlySimState, members: readonly NodeId[]): Position {
  const positions = members.flatMap((id) => {
    const node = state.nodes.get(id);
    return node ? [node.position] : [];
  });
  if (positions.length === 0) return { x: 0, y: 0 };
  const box = membersBox(positions);
  return { x: positions[0]?.x ?? box.x, y: box.y + box.height + MEMBER_GAP };
}
