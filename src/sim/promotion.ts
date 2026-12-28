import { markChanged } from './changes';
import { clusterMembers, isSql } from './clusters';
import { SIM_CONFIG } from './config';
import type { Result } from './topology';
import type { DeepReadonly, NodeId, SimState } from './types';
import { isRunning } from './vms';

/**
 * Manual promotion (D031, D202), like `pg_ctl promote` or MySQL's `STOP REPLICA; RESET REPLICA ALL`
 * and turning off `super_read_only` (D051). It takes a moment: the replica replays what it received,
 * then opens for writes. It serves reads all along, as a hot standby does.
 */

type PromotionView = DeepReadonly<Pick<SimState, 'nodes' | 'vms'>>;

const error = (message: string): Result => ({ ok: false, error: message });

/** Whether this node can be promoted now: a running replica, one at a time per cluster. */
export function canPromote(state: PromotionView, nodeId: NodeId): Result {
  const node = state.nodes.get(nodeId);
  if (!node) return error('Unknown node');
  if (!isSql(node)) return error('Only a SQL replica can be promoted');
  if (!isRunning(state, node)) return error(`${node.label} is down`);
  if (node.role === 'primary') return error(`${node.label} is already the primary`);
  if (node.draining) return error(`${node.label} is stopping`);
  for (const other of state.nodes.values())
    if (isSql(other) && other.cluster === node.cluster && other.promoting)
      return error(`${other.label} is already being promoted`);
  return { ok: true };
}

export function promote(state: SimState, nodeId: NodeId): Result {
  const check = canPromote(state, nodeId);
  if (!check.ok) return check;
  const node = state.nodes.get(nodeId);
  if (!node || !isSql(node)) return check;
  const seconds = SIM_CONFIG.resources.promoteSeconds;
  node.promoting = { remaining: seconds, total: seconds };
  markChanged(state, node);
  return check;
}

/**
 * Advance promotions by `dt` of game time. Once done, any other primary of the cluster becomes a
 * replica: a running one makes it a switchover, a dead one comes back as a replica (D031). A replica
 * that stops answering meanwhile isn't promoted.
 */
export function advancePromotions(state: SimState, dt: number): void {
  for (const node of state.nodes.values()) {
    if (!isSql(node) || !node.promoting) continue;
    if (!isRunning(state, node)) {
      delete node.promoting;
      markChanged(state, node);
      continue;
    }
    node.promoting.remaining -= dt;
    if (node.promoting.remaining > 1e-9) continue;
    delete node.promoting;
    for (const db of clusterMembers(state, node.cluster)) {
      if (db.role !== 'primary') continue;
      db.role = 'replica';
      markChanged(state, db);
    }
    node.role = 'primary';
    markChanged(state, node);
  }
}
