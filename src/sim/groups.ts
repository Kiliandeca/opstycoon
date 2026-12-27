import { markChanged, markTopologyChanged } from './changes';
import { getDefinition } from './components/registry';
import { lbLayerName } from './components/loadBalancer';
import { isSql } from './clusters';
import { dropFromGroup, groupOfNode, markGroupChanged } from './groupMembership';
import { isElasticsearch } from './search';
import { isUnlocked } from './techTree';
import {
  canConnect,
  canLink,
  connect,
  disconnect,
  edgeIdOf,
  hasEdge,
  link,
  unlink,
  type Result,
} from './topology';
import type {
  ComponentType,
  DeepReadonly,
  Group,
  GroupId,
  NodeId,
  Position,
  SimNode,
  SimState,
} from './types';

/**
 * Groups of the logical view (D063 to D075): identical components shown as one stacked node. A
 * group is a view only: no system reads it. It changes commands only: wiring a group wires every
 * member (D065), so the members stay identical (D064).
 */

const OK: Result = { ok: true };
const error = (message: string): Result => ({ ok: false, error: message });

/**
 * Kinds that can be grouped (D073). Websites are unique. Postgres, MySQL and Elasticsearch nodes
 * group within one cluster (D096).
 */
export const GROUPABLE_TYPES: readonly ComponentType[] = [
  'loadBalancer',
  'appServer',
  'redis',
  'postgres',
  'mysql',
  'elasticsearch',
];

/** The cluster a node belongs to, for the kinds that form clusters (D031, D084); null otherwise. */
export function clusterOfNode(node: DeepReadonly<SimNode>): string | null {
  return isSql(node) || isElasticsearch(node) ? node.cluster : null;
}

/** Read-only view needed by the group checks, so the UI can call them on its readonly state. */
export type GroupsView = DeepReadonly<Pick<SimState, 'nodes' | 'edges' | 'outgoing' | 'groups'>>;
type NodeView = DeepReadonly<SimNode>;

/**
 * The nodes a wire end stands for: every member when it's a group, or a node of a group (wiring
 * a member wires the group, D065); otherwise the node itself. Empty if it doesn't exist.
 */
export function wireEnds(state: GroupsView, id: string): NodeId[] {
  const group = state.groups.get(id) ?? groupOfNode(state.groups, id);
  if (group) return [...group.members];
  return state.nodes.has(id) ? [id] : [];
}

/**
 * Check a wire between two wire ends (nodes or groups) without changing anything: every member of
 * one side to every member of the other (D065). Pairs already wired are skipped.
 */
export function canWire(state: GroupsView, source: string, target: string): Result {
  const sources = wireEnds(state, source);
  const targets = wireEnds(state, target);
  if (sources.length === 0 || targets.length === 0) return error('Unknown node');
  if (sources.length > 1 && sources.some((id) => targets.includes(id))) {
    return error("A group can't be wired to itself");
  }
  let added = 0;
  for (const from of sources) {
    for (const to of targets) {
      if (hasEdge(state, from, to)) continue;
      const check = canConnect(state, from, to);
      if (!check.ok) return check;
      added++;
    }
  }
  return added === 0 ? error('Already wired') : OK;
}

/** Wire every member of one side to every member of the other (D065). All or nothing. */
export function wire(state: SimState, source: string, target: string): Result {
  const check = canWire(state, source, target);
  if (!check.ok) return check;
  for (const from of wireEnds(state, source)) {
    for (const to of wireEnds(state, target)) {
      if (!hasEdge(state, from, to)) connect(state, from, to);
    }
  }
  return OK;
}

/**
 * Delete a wire. When either end is in a group, the same wire goes from every member (D065), so
 * the members stay identical (D064).
 */
export function unwire(state: SimState, edgeId: string): Result {
  const edge = state.edges.get(edgeId);
  if (!edge) return error('Unknown wire');
  for (const from of wireEnds(state, edge.source)) {
    for (const to of wireEnds(state, edge.target)) {
      if (hasEdge(state, from, to)) disconnect(state, edgeIdOf(from, to));
    }
  }
  return OK;
}

interface Wires {
  readonly out: readonly NodeId[];
  readonly in: readonly NodeId[];
}

function wiresOf(state: GroupsView, nodeId: NodeId): Wires {
  const incoming: NodeId[] = [];
  for (const edge of state.edges.values()) if (edge.target === nodeId) incoming.push(edge.source);
  return { out: [...(state.outgoing.get(nodeId) ?? [])].sort(), in: incoming.sort() };
}

const isUnwired = (wires: Wires) => wires.out.length === 0 && wires.in.length === 0;
const label = (state: GroupsView, id: NodeId) => state.nodes.get(id)?.label ?? id;

/** Why `node` isn't like `reference` (same kind and settings, D064), or null if it is. */
function settingsDifference(reference: NodeView, node: NodeView): string | null {
  if (node.type !== reference.type) {
    return `${node.label} and ${reference.label} aren't the same kind of component`;
  }
  if (node.type === 'loadBalancer' && reference.type === 'loadBalancer' && node.layer !== reference.layer) {
    return `${node.label} is layer ${node.layer} and ${reference.label} is layer ${reference.layer}`;
  }
  if (node.type === 'appServer' && reference.type === 'appServer' && node.websiteId !== reference.websiteId) {
    return `${node.label} runs another website's application than ${reference.label}`;
  }
  // Cluster nodes group within their cluster (D096): link them first to group them.
  const cluster = clusterOfNode(node);
  if (cluster !== null && cluster !== clusterOfNode(reference)) {
    return `${node.label} is in cluster ${cluster}, not ${clusterOfNode(reference) ?? ''}: link it first`;
  }
  return null;
}

/** Why `node`'s wires differ from `reference`'s (D064), or null if they're the same. */
function wiresDifference(state: GroupsView, reference: NodeId, node: NodeId): string | null {
  const ref = wiresOf(state, reference);
  const own = wiresOf(state, node);
  for (const target of ref.out) {
    if (!own.out.includes(target)) return `${label(state, node)} isn't wired to ${label(state, target)}`;
  }
  for (const target of own.out) {
    if (!ref.out.includes(target)) return `${label(state, node)} is wired to ${label(state, target)}`;
  }
  for (const source of ref.in) {
    if (!own.in.includes(source)) return `${label(state, source)} isn't wired to ${label(state, node)}`;
  }
  for (const source of own.in) {
    if (!ref.in.includes(source)) return `${label(state, source)} is wired to ${label(state, node)}`;
  }
  return null;
}

interface GroupPlan {
  /** All members of the resulting group, in order: the first item's members come first. */
  readonly members: readonly NodeId[];
  /** Existing group that receives the others, if any item is a group. */
  readonly keep: DeepReadonly<Group> | undefined;
  /** Other existing groups merged into `keep` (D074). */
  readonly absorbed: readonly GroupId[];
  /** Unwired nodes that take the reference's wires (D069). */
  readonly adopters: readonly NodeId[];
  /** Member whose wires the group has. */
  readonly reference: NodeId;
}

/**
 * Work out a group from nodes and groups (an item that is a node of a group stands for its whole
 * group). Members must be identical (D064); an unwired node adopts the others' wires (D069).
 */
function planGroup(state: GroupsView, items: readonly string[]): GroupPlan | string {
  const members: NodeId[] = [];
  const groups: DeepReadonly<Group>[] = [];
  for (const item of items) {
    const group = state.groups.get(item) ?? groupOfNode(state.groups, item);
    if (group) {
      if (groups.includes(group)) continue;
      groups.push(group);
      members.push(...group.members);
    } else {
      if (!state.nodes.has(item)) return 'Unknown node';
      if (!members.includes(item)) members.push(item);
    }
  }
  if (members.length < 2) return 'Pick at least two components to group';
  if (groups.length === 1 && members.length === groups[0]?.members.length) return 'Already one group';

  const nodes = members.map((id) => state.nodes.get(id) as NodeView);
  const first = nodes[0] as NodeView;
  for (const node of nodes) {
    if (node.type === 'website') return "A website can't be grouped: each one is unique";
    if (!GROUPABLE_TYPES.includes(node.type)) {
      return `${getDefinition(node.type).displayName} nodes can't be grouped yet`;
    }
    const difference = settingsDifference(first, node);
    if (difference) return difference;
  }

  const wired = members.filter((id) => !isUnwired(wiresOf(state, id)));
  // Group members come first, as they already agree with each other.
  const reference = wired[0] ?? (members[0] as NodeId);
  for (const id of wired) {
    const difference = wiresDifference(state, reference, id);
    if (difference) return difference;
  }
  const referenceWires = wiresOf(state, reference);
  for (const id of [...referenceWires.out, ...referenceWires.in]) {
    if (members.includes(id)) {
      return `${label(state, reference)} is wired to ${label(state, id)}: members of a group can't be wired to each other`;
    }
  }
  const adopters = members.filter((id) => !wired.includes(id) && id !== reference);
  for (const id of adopters) {
    for (const target of referenceWires.out) {
      const check = canConnect(state, id, target);
      if (!check.ok) return check.error;
    }
    for (const source of referenceWires.in) {
      const check = canConnect(state, source, id);
      if (!check.ok) return check.error;
    }
  }
  const [keep, ...rest] = groups;
  return { members, keep, absorbed: rest.map((group) => group.id), adopters, reference };
}

/**
 * Check whether these nodes and groups can form one group, without changing anything (D064, D068).
 * Forming one, or adding to one, takes the Groups upgrade (D193). What can't be grouped anyway says
 * why first, so the upgrade is only named where it would help.
 */
export function canGroup(
  state: GroupsView & DeepReadonly<Pick<SimState, 'unlocked'>>,
  items: readonly string[],
): Result {
  const plan = planGroup(state, items);
  if (typeof plan === 'string') return error(plan);
  return isUnlocked(state, 'groups') ? OK : error('Unlock Groups in the Tech tab first');
}

/** Default name from the content (D071): the count is shown beside its + and − (D195). */
function defaultName(state: SimState, member: SimNode): string {
  if (member.type === 'appServer') {
    const website = member.websiteId === null ? undefined : state.nodes.get(member.websiteId);
    return website ? `${website.label} app` : 'app';
  }
  if (member.type === 'loadBalancer') return lbLayerName(member.layer);
  return clusterOfNode(member) ?? getDefinition(member.type).displayName;
}

/**
 * Group nodes and groups into one (D068). Existing groups merge into the first one (D074);
 * unwired nodes first take the members' wires (D069). A new group starts collapsed.
 */
export function group(state: SimState, items: readonly string[]): Result {
  const check = canGroup(state, items);
  return check.ok ? formGroup(state, items) : check;
}

/** Group them, without asking for the Groups upgrade (D193). */
function formGroup(state: SimState, items: readonly string[]): Result {
  const plan = planGroup(state, items);
  if (typeof plan === 'string') return error(plan);

  const wires = wiresOf(state, plan.reference);
  for (const id of plan.adopters) {
    for (const target of wires.out) connect(state, id, target);
    for (const source of wires.in) connect(state, source, id);
  }

  for (const id of plan.absorbed) state.groups.delete(id);
  const existing = plan.keep ? state.groups.get(plan.keep.id) : undefined;
  if (existing) {
    existing.members = [...plan.members];
    markGroupChanged(state, existing);
  } else {
    const id = nextGroupId(state);
    state.groups.set(id, {
      id,
      name: defaultName(state, state.nodes.get(plan.members[0] as NodeId) as SimNode),
      members: [...plan.members],
      expanded: false,
      rev: 0,
    });
  }
  markTopologyChanged(state);
  return OK;
}

function nextGroupId(state: SimState): GroupId {
  let id = `group-${++state.ids.nextGroup}`;
  while (state.groups.has(id)) id = `group-${++state.ids.nextGroup}`;
  return id;
}

/** Ungroup: the members stay where they are, with their wires (D070). */
export function ungroup(state: SimState, groupId: GroupId): Result {
  if (!state.groups.delete(groupId)) return error('Unknown group');
  markTopologyChanged(state);
  return OK;
}

/** A member leaves its group with its wires; a group left with one member dissolves (D070). */
export function leaveGroup(state: SimState, nodeId: NodeId): Result {
  const found = groupOfNode(state.groups, nodeId);
  if (!found) return error('Not in a group');
  found.members = found.members.filter((id) => id !== nodeId);
  if (found.members.length < 2) state.groups.delete(found.id);
  markGroupChanged(state, found);
  markTopologyChanged(state);
  return OK;
}

const MAX_GROUP_NAME = 40;

/** Rename a group (D071). */
export function renameGroup(state: SimState, groupId: GroupId, name: string): Result {
  const found = state.groups.get(groupId);
  if (!found) return error('Unknown group');
  const clean = name.trim();
  if (clean.length === 0 || clean.length > MAX_GROUP_NAME) {
    return error(`Use 1 to ${MAX_GROUP_NAME} characters`);
  }
  if (clean === found.name) return OK;
  found.name = clean;
  markGroupChanged(state, found);
  return OK;
}

/** Expand a group into its frame, or collapse it into its stack (D066, D067). Saved (D075). */
export function setGroupExpanded(state: SimState, groupId: GroupId, expanded: boolean): Result {
  const found = state.groups.get(groupId);
  if (!found) return error('Unknown group');
  if (found.expanded === expanded) return OK;
  found.expanded = expanded;
  markGroupChanged(state, found);
  markTopologyChanged(state);
  return OK;
}

/** Top-left corner of the members' positions: where the stack is drawn. */
export function groupOrigin(
  state: DeepReadonly<Pick<SimState, 'nodes'>>,
  members: readonly NodeId[],
): Position {
  let x = Infinity;
  let y = Infinity;
  for (const id of members) {
    const node = state.nodes.get(id);
    if (!node) continue;
    x = Math.min(x, node.position.x);
    y = Math.min(y, node.position.y);
  }
  return Number.isFinite(x) ? { x, y } : { x: 0, y: 0 };
}

/** Move a whole group: its members keep their layout, with their top-left corner at `position`. */
export function moveGroup(state: SimState, groupId: GroupId, position: Position): Result {
  const found = state.groups.get(groupId);
  if (!found) return error('Unknown group');
  const origin = groupOrigin(state, found.members);
  const dx = position.x - origin.x;
  const dy = position.y - origin.y;
  if (dx === 0 && dy === 0) return OK;
  for (const id of found.members) {
    const node = state.nodes.get(id);
    if (node) node.position = { x: node.position.x + dx, y: node.position.y + dy };
  }
  markGroupChanged(state, found);
  markChanged(state);
  return OK;
}

/**
 * The node a link end stands for (D031, D084): a group's (or member's) cluster is the same for
 * every member, so any member does as the source.
 */
function linkSource(state: GroupsView, id: string): NodeId | null {
  const found = state.groups.get(id);
  if (found) return found.members[0] ?? null;
  return state.nodes.has(id) ? id : null;
}

/**
 * Check a link drawn from a node or group onto a node, without changing anything. A collapsed
 * group can't be the node that joins: its members would have to move one by one (D096).
 */
export function canLinkEnds(state: GroupsView, source: string, target: string): Result {
  const from = linkSource(state, source);
  if (from === null) return error('Unknown node');
  if (state.groups.has(target)) return error('Expand the group to link one of its nodes');
  return canLink(state, from, target);
}

/**
 * Link `target` into the cluster of `source` (D031, D084), with groups kept in step (D096): the
 * target leaves its own group, since it changes cluster, and joins the source's group when it
 * can be identical to it: with no wires it adopts the group's wires (like D069), with the same
 * wires it just joins, otherwise it stays beside the group.
 */
export function linkEnds(state: SimState, source: string, target: string): Result {
  const check = canLinkEnds(state, source, target);
  if (!check.ok) return check;
  const from = linkSource(state, source) as NodeId;
  const result = link(state, from, target);
  if (!result.ok) return result;
  dropFromGroup(state, target);
  const found = groupOfNode(state.groups, from);
  if (found) {
    const plan = planGroup(state, [found.id, target]);
    // The group's wires mean the whole group, so it joins even without the Groups upgrade (D193).
    if (typeof plan !== 'string') formGroup(state, [found.id, target]);
  }
  markTopologyChanged(state);
  return OK;
}

/** Detach a node from its cluster (D031, D084); it leaves its group too, being in another cluster now (D096). */
export function unlinkNode(state: SimState, nodeId: NodeId): Result {
  const result = unlink(state, nodeId);
  if (!result.ok) return result;
  dropFromGroup(state, nodeId);
  markTopologyChanged(state);
  return OK;
}
