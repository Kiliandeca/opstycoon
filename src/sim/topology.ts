import { beginStart } from './starts';
import { stopFor, takeDown } from './rollouts';
import { markChanged, markTopologyChanged } from './changes';
import { clusterMembers, clustersOfApp, isSql, joinCluster, newClusterName } from './clusters';
import type { NodeParams } from './components/definition';
import { getDefinition, initNode } from './components/registry';
import { SIM_CONFIG } from './config';
import type {
  ComponentType,
  DeepReadonly,
  Edge,
  EdgeId,
  NodeId,
  NodeOfType,
  Position,
  SimNode,
  SimState,
  VmId,
} from './types';
import { copyClusterData } from './databases';
import { isElasticsearch, newSearchClusterName } from './search';
import { dropFromGroup } from './groupMembership';
import { createVm, demoteIfOtherPrimary, isRunning } from './vms';

export type Result = { readonly ok: true } | { readonly ok: false; readonly error: string };

const OK: Result = { ok: true };
const error = (message: string): Result => ({ ok: false, error: message });

export const edgeIdOf = (source: NodeId, target: NodeId): EdgeId => `${source}->${target}`;

export function outgoingNodes(state: SimState, nodeId: NodeId): SimNode[] {
  const targets = state.outgoing.get(nodeId) ?? [];
  const nodes: SimNode[] = [];
  for (const id of targets) {
    const node = state.nodes.get(id);
    if (node) nodes.push(node);
  }
  return nodes;
}

/** Read-only view needed for wiring checks, so the UI can call them on its readonly state. */
export type WiringView = DeepReadonly<Pick<SimState, 'nodes' | 'edges' | 'outgoing'>>;

/** True if a request wire goes from `source` to `target`. */
export function hasEdge(state: WiringView, source: NodeId, target: NodeId): boolean {
  return state.edges.has(edgeIdOf(source, target));
}

export interface CreateNodeOptions extends NodeParams {
  id?: NodeId;
  label?: string;
  /** VM to run on (D033). Omitted: a new VM of its own. Ignored for a website (D039). */
  vmId?: VmId;
}

export function createNode<T extends ComponentType>(
  state: SimState,
  type: T,
  position: Position,
  options: CreateNodeOptions = {},
): NodeOfType<T> {
  const index = ++state.ids.perType[type];
  const id = options.id ?? uniqueId(state, `${type}-${index}`);
  const definition = getDefinition(type);
  const vmId = type === 'website' ? null : (options.vmId ?? createVm(state).id);
  const node = initNode(
    type,
    {
      id,
      type,
      label: options.label ?? definition.defaultLabel?.(state) ?? `${definition.displayName} ${index}`,
      position,
      up: true,
      vmId,
      rev: 0,
      metrics: { servedPerSecond: 0, failedPerSecond: 0, forwardedPerSecond: 0 },
      counters: { served: 0, failed: 0, forwarded: 0 },
    },
    state,
    options,
  );
  state.nodes.set(id, node);
  markTopologyChanged(state);
  return node;
}

function uniqueId(state: SimState, candidate: NodeId): NodeId {
  let id = candidate;
  let suffix = 2;
  while (state.nodes.has(id)) id = `${candidate}-${suffix++}`;
  return id;
}

/** Check whether a wire from `source` to `target` is allowed, without changing anything. */
export function canConnect(state: WiringView, source: NodeId, target: NodeId): Result {
  const from = state.nodes.get(source);
  const to = state.nodes.get(target);
  if (!from || !to) return error('Unknown node');
  if (source === target) return error('A node cannot be wired to itself');
  if (hasEdge(state, source, target)) return error('Already wired');
  const definition = getDefinition(from.type);
  if (getDefinition(to.type).input === null || !definition.connectsTo.includes(to.type)) {
    return error(`${definition.displayName} cannot be wired to ${getDefinition(to.type).displayName}`);
  }
  // A website reaches its app servers directly only if they run its application (D021).
  if (from.type === 'website' && to.type === 'appServer' && to.websiteId !== from.id) {
    return error(`${to.label} runs another website's application`);
  }
  // Load balancers may be chained, of either layer, but never in a loop (D047, D048).
  if (from.type === 'loadBalancer' && to.type === 'loadBalancer' && reaches(state, target, source)) {
    return error('This wire would make a loop');
  }
  // An app server only queries what its application uses (D051).
  if (from.type === 'appServer') {
    const website = from.websiteId === null ? undefined : state.nodes.get(from.websiteId);
    const needs = website?.type === 'website' ? website.app : undefined;
    if (needs && isSql(to) && to.type !== needs.sql) {
      return error(`${website?.label}'s app uses ${getDefinition(needs.sql).displayName}`);
    }
    if (needs && to.type === 'redis' && needs.redis === 'none') {
      return error(`${website?.label}'s app doesn't use Redis`);
    }
  }
  if (from.type === 'appServer' && to.type === 'elasticsearch') {
    const website = from.websiteId === null ? undefined : state.nodes.get(from.websiteId);
    if (website?.type === 'website' && !website.app.search) {
      return error(`${website.label}'s app doesn't use search`);
    }
    // Like SQL, an app uses one Elasticsearch cluster (D084): its wires are the client's node list.
    const other = (state.outgoing.get(source) ?? [])
      .map((id) => state.nodes.get(id))
      .find((node) => node !== undefined && isElasticsearch(node) && node.cluster !== to.cluster);
    if (other && isElasticsearch(other)) {
      return error(`${from.label} uses cluster ${other.cluster}: link this node to it first`);
    }
  }
  // An app server talks to one SQL cluster (D022). Its wires are its connection string's
  // host list (D031); joining clusters is done by linking.
  if (from.type === 'appServer' && isSql(to)) {
    const [cluster] = clustersOfApp(state, source);
    if (cluster !== undefined && cluster !== to.cluster) {
      return error(`${from.label} uses cluster ${cluster}: link this database to it first`);
    }
  }
  return OK;
}

/** True if a path of wires leads from `start` to `goal`. */
function reaches(state: WiringView, start: NodeId, goal: NodeId): boolean {
  const seen = new Set<NodeId>();
  const stack = [start];
  while (stack.length) {
    const id = stack.pop() as NodeId;
    if (id === goal) return true;
    if (seen.has(id)) continue;
    seen.add(id);
    stack.push(...(state.outgoing.get(id) ?? []));
  }
  return false;
}

export function connect(state: SimState, source: NodeId, target: NodeId): Result {
  const check = canConnect(state, source, target);
  if (!check.ok) return check;
  const from = state.nodes.get(source);
  const edge: Edge = { id: edgeIdOf(source, target), source, target };
  state.edges.set(edge.id, edge);
  state.outgoing.set(source, [...(state.outgoing.get(source) ?? []), target]);
  if (from?.type === 'loadBalancer') {
    from.backends[target] = { healthy: true, consecutiveFailures: 0, consecutiveSuccesses: 0 };
    markChanged(state, from);
  }
  markTopologyChanged(state);
  return OK;
}

/**
 * Check whether `target` may join the cluster of `source` (D031): both are SQL nodes of the same
 * engine (D051) and of different clusters, and no app server would end up wired to two clusters.
 */
export function canLink(state: WiringView, source: NodeId, target: NodeId): Result {
  const from = state.nodes.get(source);
  const to = state.nodes.get(target);
  if (!from || !to) return error('Unknown node');
  if (isElasticsearch(from) || isElasticsearch(to)) {
    if (!isElasticsearch(from) || !isElasticsearch(to))
      return error('Only Elasticsearch nodes join its clusters');
    if (from.cluster === to.cluster) return error('Already in the same cluster');
    return appsKeepOneSearchCluster(state, to.id, to.cluster);
  }
  if (!isSql(from) || !isSql(to)) return error('Only SQL databases replicate');
  if (from.type !== to.type) return error('Postgres and MySQL nodes cannot replicate to each other');
  if (from.cluster === to.cluster) return error('Already in the same cluster');
  return appsKeepOneCluster(state, to.id, to.cluster);
}

/**
 * Link: the player drags from a cluster (any member) onto another node of the same engine, which
 * joins that cluster (D031). It becomes a replica of the cluster's primary, re-cloned from it
 * (pg_basebackup for Postgres, a clone or dump for MySQL).
 * Only the dropped-onto node moves; the rest of its old cluster stays where it was.
 */
export function link(state: SimState, source: NodeId, target: NodeId): Result {
  const check = canLink(state, source, target);
  if (!check.ok) return check;
  const from = state.nodes.get(source);
  const to = state.nodes.get(target);
  if (from && to && isElasticsearch(from) && isElasticsearch(to)) {
    // It leaves its own cluster (its copies there are lost to it) and asks to join this one (D084).
    to.cluster = from.cluster;
    markChanged(state, to);
    markTopologyChanged(state);
    return OK;
  }
  if (!from || !to || !isSql(from) || !isSql(to)) return check;
  joinCluster(state, to, from.cluster);
  // It takes the cluster's data and loses its own (D060).
  copyClusterData(state, to);
  markTopologyChanged(state);
  return OK;
}

/**
 * Check whether a node can leave its cluster (deleting its replication line). Refused if it's
 * alone, or if an app server is wired to it and to other members (an app uses one cluster).
 */
export function canUnlink(state: WiringView, nodeId: NodeId): Result {
  const node = state.nodes.get(nodeId);
  if (node && isElasticsearch(node)) {
    const alone = ![...state.nodes.values()].some(
      (other) => other.id !== nodeId && isElasticsearch(other) && other.cluster === node.cluster,
    );
    if (alone) return error(`${node.label} is not linked to anything`);
    return appsKeepOneSearchCluster(state, nodeId, node.cluster);
  }
  if (!node || !isSql(node)) return error('Only a SQL database is in a cluster');
  const alone = ![...state.nodes.values()].some(
    (other) => other.id !== nodeId && isSql(other) && other.cluster === node.cluster,
  );
  if (alone) return error(`${node.label} is not linked to anything`);
  return appsKeepOneCluster(state, nodeId, node.cluster);
}

/**
 * Detach a node from its cluster: it becomes a cluster of its own and keeps its role, so a
 * detached replica stays a read-only standby until promoted. It keeps its copy of every database,
 * which from now on grows apart from the cluster's (D060).
 */
export function unlink(state: SimState, nodeId: NodeId): Result {
  const check = canUnlink(state, nodeId);
  if (!check.ok) return check;
  const node = state.nodes.get(nodeId);
  if (node && isElasticsearch(node)) {
    // It leaves and forms a new single-node cluster of its own, empty.
    node.cluster = newSearchClusterName(state);
    markChanged(state, node);
    markTopologyChanged(state);
    return OK;
  }
  if (!node || !isSql(node)) return check;
  node.cluster = newClusterName(state);
  markChanged(state, node);
  markTopologyChanged(state);
  return OK;
}

/** Refuse moving `nodeId` out of `cluster` if an app server is wired to it and to another member. */
function appsKeepOneCluster(state: WiringView, nodeId: NodeId, cluster: string): Result {
  for (const app of state.nodes.values()) {
    if (app.type !== 'appServer') continue;
    const targets = state.outgoing.get(app.id) ?? [];
    if (!targets.includes(nodeId)) continue;
    const usesOther = targets.some((id) => {
      const other = state.nodes.get(id);
      return id !== nodeId && other !== undefined && isSql(other) && other.cluster === cluster;
    });
    if (usesOther)
      return error(`${app.label} is wired to it and to cluster ${cluster}: remove one wire first`);
  }
  return OK;
}

/** Like `appsKeepOneCluster`, for Elasticsearch clusters (D084). */
function appsKeepOneSearchCluster(state: WiringView, nodeId: NodeId, cluster: string): Result {
  for (const app of state.nodes.values()) {
    if (app.type !== 'appServer') continue;
    const targets = state.outgoing.get(app.id) ?? [];
    if (!targets.includes(nodeId)) continue;
    const usesOther = targets.some((id) => {
      const other = state.nodes.get(id);
      return id !== nodeId && other !== undefined && isElasticsearch(other) && other.cluster === cluster;
    });
    if (usesOther)
      return error(`${app.label} is wired to it and to cluster ${cluster}: remove one wire first`);
  }
  return OK;
}

/** Set an Elasticsearch index's `number_of_replicas` (D086), changeable any time like the real setting. */
export function setIndexReplicas(
  state: SimState,
  nodeId: NodeId,
  indexName: string,
  replicas: number,
): Result {
  const node = state.nodes.get(nodeId);
  if (!node || !isElasticsearch(node)) return error('Only an Elasticsearch node has indices');
  const cluster = state.searchClusters.get(node.cluster);
  const index = cluster?.indices.find((candidate) => candidate.name === indexName);
  if (!cluster || !index) return error(`No index ${indexName}`);
  if (cluster.master === null) return error('The cluster has no master: settings cannot change');
  if (!Number.isInteger(replicas) || replicas < 0 || replicas > SIM_CONFIG.search.maxReplicas) {
    return error(`Use 0 to ${SIM_CONFIG.search.maxReplicas} replicas`);
  }
  if (index.replicas === replicas) return OK;
  index.replicas = replicas;
  // Raising it allocates new replicas at once; only replicas lost with a node wait (D087).
  index.delayedUntil = 0;
  markChanged(state, node);
  return OK;
}

export function disconnect(state: SimState, edgeId: EdgeId): Result {
  const edge = state.edges.get(edgeId);
  if (!edge) return error('Unknown wire');
  state.edges.delete(edgeId);
  const remaining = (state.outgoing.get(edge.source) ?? []).filter((id) => id !== edge.target);
  if (remaining.length) state.outgoing.set(edge.source, remaining);
  else state.outgoing.delete(edge.source);

  const from = state.nodes.get(edge.source);
  if (from?.type === 'loadBalancer') {
    from.backends = Object.fromEntries(Object.entries(from.backends).filter(([id]) => id !== edge.target));
    markChanged(state, from);
  }
  // Packets in flight on this wire (in either direction) are lost.
  state.packets = state.packets.filter(
    (p) =>
      !((p.from === edge.source && p.to === edge.target) || (p.from === edge.target && p.to === edge.source)),
  );
  markTopologyChanged(state);
  return OK;
}

export function removeNode(
  state: SimState,
  nodeId: NodeId,
  options: { readonly keepGroup?: boolean } = {},
): Result {
  if (!state.nodes.has(nodeId)) return error('Unknown node');
  for (const edge of [...state.edges.values()]) {
    if (edge.source === nodeId || edge.target === nodeId) disconnect(state, edge.id);
  }
  // Packets at the node are lost; responses due to come back through it fail on the way (I-130).
  state.packets = state.packets.filter((p) => p.from !== nodeId && p.to !== nodeId);
  state.searchPackets = state.searchPackets.filter((p) => p.from !== nodeId && p.to !== nodeId);
  state.outcomes = state.outcomes.filter((o) => o.nodeId !== nodeId);
  state.nodes.delete(nodeId);
  dropFromGroup(state, nodeId, options.keepGroup);
  // A deleted website's app servers stay, with no application (D021).
  for (const node of state.nodes.values()) {
    if (node.type === 'appServer' && node.websiteId === nodeId) {
      node.websiteId = null;
      markChanged(state, node);
    }
  }
  markTopologyChanged(state);
  return OK;
}

export function moveNode(state: SimState, nodeId: NodeId, position: Position): Result {
  const node = state.nodes.get(nodeId);
  if (!node) return error('Unknown node');
  node.position = position;
  markChanged(state);
  return OK;
}

export function setNodeUp(state: SimState, nodeId: NodeId, up: boolean): Result {
  const node = state.nodes.get(nodeId);
  if (!node) return error('Unknown node');
  // A website is where the traffic comes from, not a server: it can't crash (same as Users before D019).
  if (node.type === 'website') return error('A website cannot be killed');
  if (node.up === up) return OK;
  if (!up) {
    takeDown(state, node);
    return OK;
  }
  node.up = true;
  delete node.oomKilled;
  delete node.stopped;
  // A repaired component starts before it answers (D109).
  beginStart(state, node, 'start');
  // Promote already demotes a former primary; this is a guard (D031).
  demoteIfOtherPrimary(state, node);
  markChanged(state, node);
  return OK;
}

/** The player stops a component on purpose (D187), gracefully once unlocked (D189). */
export function stopNode(state: SimState, nodeId: NodeId): Result {
  const node = state.nodes.get(nodeId);
  if (node?.type === 'website') return error('A website cannot be stopped');
  if (node && !node.up) return error('It is already down');
  if (node?.draining && node.draining.then.kind !== 'deploy' && node.draining.then.kind !== 'move')
    return error('It is already stopping');
  if (!node) return error('Unknown node');
  stopFor(state, node, { kind: 'stop' });
  return OK;
}

/** Set a website's number of users, rounded and clamped to [0, maxUsers] (D019). */
export function setWebsiteUsers(state: SimState, nodeId: NodeId, users: number): Result {
  const node = state.nodes.get(nodeId);
  if (!node) return error('Unknown node');
  if (node.type !== 'website') return error('Only a website has users');
  if (!Number.isFinite(users)) return error('Invalid number of users');
  const clamped = Math.max(0, Math.min(SIM_CONFIG.website.maxUsers, Math.round(users)));
  if (node.users === clamped) return OK;
  node.users = clamped;
  markChanged(state, node);
  return OK;
}

/** Set a website's DNS TTL (D044). Like a real TTL change, each resolver group sees it at its next refresh. */
export function setWebsiteTtl(state: SimState, nodeId: NodeId, ttlSeconds: number): Result {
  const node = state.nodes.get(nodeId);
  if (!node) return error('Unknown node');
  if (node.type !== 'website') return error('Only a website has a DNS TTL');
  if (!(SIM_CONFIG.dns.ttlPresets as readonly number[]).includes(ttlSeconds)) return error('Unsupported TTL');
  if (node.ttlSeconds === ttlSeconds) return OK;
  node.ttlSeconds = ttlSeconds;
  markChanged(state, node);
  return OK;
}

const CLUSTER_NAME = /^[a-z0-9][a-z0-9_-]{0,31}$/;

/** Rename the cluster a SQL node belongs to (all its members). Membership comes from links (D031). */
export function renameCluster(state: SimState, nodeId: NodeId, name: string): Result {
  const node = state.nodes.get(nodeId);
  if (!node) return error('Unknown node');
  if (!isSql(node)) return error('Only a SQL database has a cluster');
  const clean = name.trim().toLowerCase();
  if (!CLUSTER_NAME.test(clean))
    return error('Use 1 to 32 characters: lowercase letters, digits, "-" or "_"');
  if (clean === node.cluster) return OK;
  if (clusterMembers(state, clean).length > 0) return error(`Another cluster is already named ${clean}`);
  for (const db of clusterMembers(state, node.cluster)) {
    db.cluster = clean;
    markChanged(state, db);
  }
  return OK;
}

/**
 * Manual promotion (D031), like `pg_ctl promote` or MySQL's `STOP REPLICA; RESET REPLICA ALL` and
 * turning off `super_read_only` (D051): a running replica becomes its cluster's primary.
 * Any other primary of the cluster becomes a replica: if it's running, this is a switchover; if
 * it's down, it will come back as a replica when repaired.
 */
export function promote(state: SimState, nodeId: NodeId): Result {
  const node = state.nodes.get(nodeId);
  if (!node) return error('Unknown node');
  if (!isSql(node)) return error('Only a SQL replica can be promoted');
  if (!isRunning(state, node)) return error(`${node.label} is down`);
  if (node.role === 'primary') return error(`${node.label} is already the primary`);
  for (const db of clusterMembers(state, node.cluster)) {
    if (db.role !== 'primary') continue;
    db.role = 'replica';
    markChanged(state, db);
  }
  node.role = 'primary';
  markChanged(state, node);
  return OK;
}
