import { isSql } from './clusters';
import { SIM_CONFIG } from './config';
import { group as joinGroup, linkEnds, type GroupsView } from './groups';
import { isRemoving, pendingRequests, stopFor } from './rollouts';
import { isElasticsearch } from './search';
import { beginStart } from './starts';
import { isUnlocked } from './techTree';
import { createNode, removeNode, type Result } from './topology';
import type { DeepReadonly, GroupId, NodeId, Position, SimNode, SimState, VmId } from './types';
import { isRunning } from './vms';

/**
 * Adding and removing one member of a group with a click (D194, D196). Each kind does it as the real
 * software does: a SQL replica copies the primary, an Elasticsearch node joins the cluster.
 */

type WorldView = GroupsView & DeepReadonly<Pick<SimState, 'vms' | 'unlocked' | 'searchClusters'>>;
type NodeView = DeepReadonly<SimNode>;

const OK: Result = { ok: true };
const error = (message: string) => ({ ok: false, error: message }) as const;

function membersOf(state: WorldView, groupId: GroupId): NodeView[] {
  return (state.groups.get(groupId)?.members ?? []).flatMap((id) => state.nodes.get(id) ?? []);
}

/** Whether a replica can be added, its VM aside. Growing a group takes the Groups upgrade (D193). */
export function canAddReplica(state: WorldView, groupId: GroupId): Result {
  const first = membersOf(state, groupId)[0];
  if (!first) return error('Unknown group');
  if (!isUnlocked(state, 'groups')) return error('Unlock Groups in the Tech tab first');
  if (first.type === 'appServer' && first.websiteId === null) return error('Its application was deleted');
  if (isSql(first)) {
    // It starts as a copy of the primary (pg_basebackup, a MySQL clone), which must be there to copy.
    const primary = [...state.nodes.values()].find(
      (node) => isSql(node) && node.cluster === first.cluster && node.role === 'primary',
    );
    if (!primary) return error('A new replica copies the primary: promote one first');
    if (!isRunning(state, primary)) return error(`A new replica copies ${primary.label}, which is down`);
  }
  return OK;
}

/** The release most app servers run, the newer one on a tie. */
function groupRelease(members: readonly NodeView[]): number {
  const releases = members.flatMap((node) => (node.type === 'appServer' ? [node.release] : []));
  const count = (release: number) => releases.filter((other) => other === release).length;
  return releases.reduce((best, release) => {
    const more = count(release) - count(best);
    return more > 0 || (more === 0 && release > best) ? release : best;
  }, releases[0] ?? 0);
}

/**
 * Add a component like the group's others: same settings, wires and cluster, on `vmId` (a new VM
 * when undefined). An app server runs the group's release, not the latest: adding capacity isn't a
 * release (D185). It installs and starts first; load balancers, apps and DNS send it nothing until
 * it answers.
 */
export function addReplica(
  state: SimState,
  groupId: GroupId,
  position: Position,
  vmId: VmId | undefined,
): Result {
  const check = canAddReplica(state, groupId);
  if (!check.ok) return check;
  const members = membersOf(state, groupId);
  const first = members[0] as NodeView;
  const release = groupRelease(members);
  const node = createNode(state, first.type, position, {
    vmId,
    ...(first.type === 'appServer' ? { websiteId: first.websiteId ?? undefined } : {}),
    ...(first.type === 'loadBalancer' ? { layer: first.layer } : {}),
  });
  if (node.type === 'appServer') node.release = release;
  node.drained = true;
  node.joining = true;
  beginStart(state, node, 'start', { install: true });
  if (isSql(node) || isElasticsearch(node)) return linkEnds(state, groupId, node.id);
  return joinGroup(state, [groupId, node.id]);
}

/** An index whose only complete copy is on this Elasticsearch node, or null: removing it would lose it. */
function onlyCopyOn(state: WorldView, node: NodeView): string | null {
  if (!isElasticsearch(node)) return null;
  const staying = (id: NodeId) => {
    const other = state.nodes.get(id);
    return id !== node.id && other !== undefined && !isRemoving(other);
  };
  for (const index of state.searchClusters.get(node.cluster)?.indices ?? []) {
    const holders = [
      ...index.copies.filter((copy) => copy.state === 'started').map((copy) => copy.nodeId),
      ...index.staleCopies.filter((copy) => copy.inSync).map((copy) => copy.nodeId),
    ];
    if (holders.includes(node.id) && !holders.some(staying)) return index.name;
  }
  return null;
}

/** Why this member must stay, or null: its cluster relies on it, or it holds data nobody else has. */
function whyKept(state: WorldView, node: NodeView): string | null {
  if (isSql(node) && node.role === 'primary') {
    const name = node.type === 'mysql' ? 'source' : 'primary';
    return `${node.label} is the ${name}: promote another one to remove it`;
  }
  if (isSql(node) && node.promoting) return `${node.label} is being promoted`;
  if (!isElasticsearch(node)) return null;
  if (state.searchClusters.get(node.cluster)?.master === node.id) return `${node.label} is the master`;
  const index = onlyCopyOn(state, node);
  return index === null ? null : `${node.label} holds the only copy of ${index}: give it a replica first`;
}

/** Apps use the first Redis they're wired to; the others are spare. */
function isRedisInUse(state: WorldView, node: NodeView): boolean {
  if (node.type !== 'redis') return false;
  return [...state.outgoing.values()].some(
    (targets) => targets.find((id) => state.nodes.get(id)?.type === 'redis') === node.id,
  );
}

/**
 * The member − removes: one that doesn't answer first, then one that shares its VM with the most
 * other members, then the newest. Never a primary, an elected master or the only copy of an index.
 */
export function replicaToRemove(
  state: WorldView,
  groupId: GroupId,
): { readonly ok: true; readonly nodeId: NodeId } | { readonly ok: false; readonly error: string } {
  const staying = membersOf(state, groupId).filter((node) => !isRemoving(node));
  if (staying.length < 2) return error('A group keeps at least one member');
  const removable = staying.filter((node) => whyKept(state, node) === null);
  const rank = (node: NodeView): number => {
    if (!isRunning(state, node)) return Infinity;
    if (isRedisInUse(state, node)) return 0;
    return staying.filter((other) => other.vmId === node.vmId).length;
  };
  const [first, ...rest] = removable;
  if (!first) {
    const reasons = staying.flatMap((node) => whyKept(state, node) ?? []);
    return error(reasons[reasons.length - 1] ?? 'Nothing to remove');
  }
  return {
    ok: true,
    nodeId: rest.reduce((best, node) => (rank(node) >= rank(best) ? node : best), first).id,
  };
}

/** Remove one member (`replicaToRemove`), gracefully once unlocked (D189). Its VM stays. */
export function removeReplica(state: SimState, groupId: GroupId): Result {
  const removal = replicaToRemove(state, groupId);
  if (!removal.ok) return removal;
  const node = state.nodes.get(removal.nodeId);
  if (!node) return error('Unknown node');
  if (isUnlocked(state, 'rolloutGraceful') && isRunning(state, node)) {
    stopFor(state, node, { kind: 'remove' });
    return OK;
  }
  return removeNode(state, node.id, { keepGroup: true });
}

/** Whether users' resolvers still hand this address out (D041): its DNS record is gone, not their cached copy. */
function isCachedInDns(state: SimState, nodeId: NodeId): boolean {
  for (const node of state.nodes.values())
    if (node.type === 'website' && node.resolvers.some((cache) => cache.targets.includes(nodeId)))
      return true;
  return false;
}

/**
 * Remove the members that are done with their requests, that stopped meanwhile, or at the limit. One
 * users reach by DNS first waits for the last cached record to expire, as an admin does.
 */
export function advanceRemovals(state: SimState, dt: number): void {
  for (const node of [...state.nodes.values()]) {
    if (!node.draining || !isRemoving(node)) continue;
    if (isRunning(state, node) && isCachedInDns(state, node.id)) continue;
    node.draining.elapsed += dt;
    if (
      !isRunning(state, node) ||
      node.draining.elapsed >= SIM_CONFIG.resources.drainLimitSeconds ||
      pendingRequests(state, node) === 0
    )
      removeNode(state, node.id, { keepGroup: true });
  }
}
