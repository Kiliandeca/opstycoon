import type { Group, GroupId, NodeId, SimState } from './types';

/**
 * Group membership lookups (D063), kept apart from groups.ts so topology can use them without an
 * import cycle.
 */

/** The group a node belongs to, if any. Works on the live state and on the UI's read-only view. */
export function groupOfNode<G extends { readonly members: readonly NodeId[] }>(
  groups: ReadonlyMap<GroupId, G>,
  nodeId: NodeId,
): G | undefined {
  for (const group of groups.values()) if (group.members.includes(nodeId)) return group;
  return undefined;
}

/** Record a change to a group the UI should redraw. */
export function markGroupChanged(state: SimState, group: Group): void {
  group.rev++;
  state.revision++;
}

/**
 * Take a deleted node out of its group; a group left with one member dissolves (D070), unless
 * `keepLast`: a group the player shrinks can go down to one, and grow again (D194).
 */
export function dropFromGroup(state: SimState, nodeId: NodeId, keepLast = false): void {
  const group = groupOfNode(state.groups, nodeId);
  if (!group) return;
  group.members = group.members.filter((id) => id !== nodeId);
  if (group.members.length < (keepLast ? 1 : 2)) state.groups.delete(group.id);
  markGroupChanged(state, group);
}
