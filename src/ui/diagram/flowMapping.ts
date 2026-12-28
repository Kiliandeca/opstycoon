import type { Edge, Node } from '@xyflow/react';
import {
  getDefinition,
  replicationLinks,
  staleRecords,
  type EdgeId,
  type GroupId,
  type NodeId,
  type Position,
  type ReadonlySimState,
} from '../../sim';
import { displayIdOf, displayIndex, frameRect, representative } from './groupLayout';
import type { StaleEdgeData } from './StaleEdge';

export type InfraNodeData = { nodeId: NodeId; rev: number };
export type InfraFlowNode = Node<InfraNodeData, 'infra'>;
/** A collapsed group, drawn as a stack (D066). `key` changes whenever the stack must redraw. */
export type GroupNodeData = { groupId: GroupId; key: string };
export type GroupFlowNode = Node<GroupNodeData, 'groupStack'>;
/** An expanded group's frame around its members (D067). */
export type FrameNodeData = { groupId: GroupId; key: string; width: number; height: number };
export type FrameFlowNode = Node<FrameNodeData, 'groupFrame'>;
export type DiagramFlowNode = InfraFlowNode | GroupFlowNode | FrameFlowNode;

/** A member being dragged, at its position when the drag started (see `frameRect`). */
export type FrozenMember = { readonly nodeId: NodeId; readonly position: Position } | null;

/**
 * Bring React Flow nodes in line with the simulation. Unchanged nodes keep their object identity
 * (so React Flow skips re-rendering them) and React Flow's own fields (selection, measured size).
 * Members of a collapsed group are replaced by one stack (D066); an expanded group gets a frame
 * behind its members (D067). Returns `previous` itself when nothing changed.
 */
export function syncFlowNodes(
  previous: DiagramFlowNode[],
  state: ReadonlySimState,
  frozen: FrozenMember = null,
): DiagramFlowNode[] {
  const byId = new Map(previous.map((node) => [node.id, node]));
  const index = displayIndex(state);
  const next: DiagramFlowNode[] = [];
  const keep = (node: DiagramFlowNode) => {
    next.push(node);
  };

  for (const group of state.groups.values()) {
    if (!group.expanded) continue;
    const rect = frameRect(state, group, frozen);
    const key = `${group.rev}|${group.members.join(',')}|${rect.width}x${rect.height}`;
    const old = byId.get(group.id);
    if (
      old?.type === 'groupFrame' &&
      old.data.key === key &&
      old.position.x === rect.x &&
      old.position.y === rect.y
    ) {
      keep(old);
      continue;
    }
    const data: FrameNodeData = { groupId: group.id, key, width: rect.width, height: rect.height };
    const fields = {
      id: group.id,
      type: 'groupFrame' as const,
      position: { x: rect.x, y: rect.y },
      data,
      deletable: false,
      zIndex: -1,
      style: { width: rect.width, height: rect.height, pointerEvents: 'none' as const },
    };
    keep(old?.type === 'groupFrame' ? { ...old, ...fields } : fields);
  }

  for (const node of state.nodes.values()) {
    if (index.stackOf.has(node.id)) continue;
    const old = byId.get(node.id);
    const samePosition = old?.position.x === node.position.x && old.position.y === node.position.y;
    if (old?.type === 'infra' && samePosition && old.data.rev === node.rev) {
      keep(old);
      continue;
    }
    const position = { x: node.position.x, y: node.position.y };
    const data = { nodeId: node.id, rev: node.rev };
    keep(old?.type === 'infra' ? { ...old, position, data } : { id: node.id, type: 'infra', position, data });
  }

  for (const [groupId, position] of index.stacks) {
    const group = state.groups.get(groupId);
    if (!group) continue;
    const key = `${group.rev}|${group.members.map((id) => `${id}:${state.nodes.get(id)?.rev ?? 0}`).join(',')}`;
    const old = byId.get(groupId);
    if (
      old?.type === 'groupStack' &&
      old.data.key === key &&
      old.position.x === position.x &&
      old.position.y === position.y
    ) {
      keep(old);
      continue;
    }
    const fields = {
      id: groupId,
      type: 'groupStack' as const,
      position: { x: position.x, y: position.y },
      data: { groupId, key },
      deletable: false,
    };
    keep(old?.type === 'groupStack' ? { ...old, ...fields } : fields);
  }

  const unchanged = next.length === previous.length && next.every((node, i) => node === previous[i]);
  return unchanged ? previous : next;
}

/** A wire as drawn: the simulation wires it stands for (several for a collapsed group's wire, D065). */
export type WireEdgeData = { edgeIds: readonly EdgeId[] };

/** A replication line's React Flow data: which replica deleting it detaches (D031). */
/** `engine` colors the line (D081). */
export type LinkEdgeData = { replica: NodeId; engine: 'postgres' | 'mysql' | 'elasticsearch' };

/**
 * Same idea for wires, plus the replication lines derived from Postgres roles (D031). Edges never
 * change in place (a replication line moving to a new primary gets a new id), so identity is enough.
 */
export function syncFlowEdges(previous: Edge[], state: ReadonlySimState): Edge[] {
  const byId = new Map(previous.map((edge) => [edge.id, edge]));
  const next: Edge[] = [];
  // A wire to or from a collapsed group is drawn once, for all its members (D065).
  const wires = new Map<string, { source: string; target: string; edgeIds: EdgeId[] }>();
  for (const edge of state.edges.values()) {
    const source = displayIdOf(state, edge.source);
    const target = displayIdOf(state, edge.target);
    const key = `${source}->${target}`;
    const entry = wires.get(key) ?? { source, target, edgeIds: [] };
    entry.edgeIds.push(edge.id);
    wires.set(key, entry);
  }
  for (const [key, wire] of wires) {
    const only = wire.edgeIds.length === 1 ? state.edges.get(wire.edgeIds[0] ?? '') : undefined;
    const single = only !== undefined && only.source === wire.source && only.target === wire.target;
    const id = single ? (wire.edgeIds[0] as EdgeId) : `wires:${key}`;
    const old = byId.get(id);
    const oldIds = (old?.data as WireEdgeData | undefined)?.edgeIds;
    if (old && oldIds?.join(',') === wire.edgeIds.join(',')) {
      next.push(old);
      continue;
    }
    // Wires attach to the ports of the target's protocol (D023).
    const target = representative(state, wire.target);
    const protocol = target ? (getDefinition(target.type).input ?? undefined) : undefined;
    const data: WireEdgeData = { edgeIds: wire.edgeIds };
    next.push({
      id,
      source: wire.source,
      target: wire.target,
      sourceHandle: protocol,
      targetHandle: protocol,
      type: 'wire',
      data,
    });
  }
  // Cluster lines attach to a collapsed group's stack; lines between two members of one stack are
  // hidden, and several lines between the same two drawn nodes are drawn once (D096).
  const linkIds = new Set<string>();
  for (const link of replicationLinks(state)) {
    const upstream = displayIdOf(state, link.upstream);
    const replica = displayIdOf(state, link.replica);
    if (upstream === replica) continue;
    const merged = upstream !== link.upstream || replica !== link.replica;
    const id = merged ? `link:${upstream}:${replica}` : link.id;
    if (linkIds.has(id)) continue;
    linkIds.add(id);
    // Deleting a line to a stack detaches the node outside it, never a hidden member.
    const detached = replica !== link.replica ? link.upstream : link.replica;
    const type = state.nodes.get(link.replica)?.type;
    const engine = type === 'mysql' || type === 'elasticsearch' ? type : 'postgres';
    const data: LinkEdgeData = { replica: detached, engine };
    const old = byId.get(id);
    next.push(
      old && (old.data as LinkEdgeData | undefined)?.replica === detached
        ? old
        : {
            id,
            source: upstream,
            target: replica,
            sourceHandle: 'replication',
            targetHandle: 'replication',
            type: 'link',
            data,
          },
    );
  }
  // Ghost paths of deleted DNS records still cached (D041). Their countdown changes, so compare it.
  const staleIds = new Set<string>();
  for (const record of staleRecords(state)) {
    const target = displayIdOf(state, record.targetId);
    const id = `stale:${record.websiteId}:${target}`;
    if (staleIds.has(id)) continue;
    staleIds.add(id);
    const data: StaleEdgeData = { remaining: Math.ceil(record.remaining) };
    const old = byId.get(id);
    if (!state.nodes.has(record.targetId)) continue; // a deleted server: nothing to draw to
    next.push(
      old && (old.data as StaleEdgeData | undefined)?.remaining === data.remaining
        ? old
        : {
            id,
            source: record.websiteId,
            target,
            sourceHandle: 'http',
            targetHandle: 'http',
            type: 'stale',
            data,
            selectable: false,
            deletable: false,
            focusable: false,
          },
    );
  }
  // Other deleted wires, until the responses still due over them are back (D197).
  const closingIds = new Set<string>();
  for (const edge of state.closingEdges.values()) {
    const source = displayIdOf(state, edge.source);
    const target = displayIdOf(state, edge.target);
    const id = `closing:${source}:${target}`;
    // Another member of a collapsed group may still be wired, or its DNS record cached.
    if (source === target || closingIds.has(id) || wires.has(`${source}->${target}`)) continue;
    if (staleIds.has(`stale:${source}:${target}`)) continue;
    const node = state.nodes.get(edge.target);
    if (!node) continue;
    closingIds.add(id);
    const protocol = getDefinition(node.type).input ?? undefined;
    next.push(
      byId.get(id) ?? {
        id,
        source,
        target,
        sourceHandle: protocol,
        targetHandle: protocol,
        type: 'stale',
        data: { remaining: null } satisfies StaleEdgeData,
        selectable: false,
        deletable: false,
        focusable: false,
      },
    );
  }
  const unchanged = next.length === previous.length && next.every((edge, index) => edge === previous[index]);
  return unchanged ? previous : next;
}

/** The replica a replication line's deletion detaches, or null for a wire. */
export function linkReplica(edge: Edge | undefined): NodeId | null {
  return edge?.type === 'link' ? ((edge.data as LinkEdgeData | undefined)?.replica ?? null) : null;
}

/** The simulation wires a drawn wire stands for. */
export function wireEdgeIds(edge: Edge | undefined): readonly EdgeId[] {
  return edge?.type === 'wire' ? ((edge.data as WireEdgeData | undefined)?.edgeIds ?? [edge.id]) : [];
}
