import { fitsBeside } from '../resources';
import { stopFor } from '../rollouts';
import { deployBeside, isUpdatingBeside } from '../starts';
import { rolloutMode } from '../techTree';
import type { Result } from '../topology';
import type { DeepReadonly, NodeId, SimNode, SimState } from '../types';
import { isSql } from '../clusters';
import { isRunning } from '../vms';
import { pendingRelease } from './releases';

/** Updating a component to its latest release (D185, D203), the best way unlocked (D189). */

type WorldView = DeepReadonly<Pick<SimState, 'nodes' | 'vms' | 'software'>>;

/** Whether the latest release can be deployed on this component right now. */
export function canDeploy(state: WorldView, nodeId: NodeId): Result {
  const node = state.nodes.get(nodeId);
  if (!node || node.type === 'website') return { ok: false, error: 'Only what runs on a VM is updated' };
  if (pendingRelease(state, node) === null) return { ok: false, error: 'It already runs the latest version' };
  if (isSql(node) && node.promoting) return { ok: false, error: 'It is being promoted' };
  if (node.draining) return { ok: false, error: 'It is finishing its requests' };
  if (isUpdatingBeside(node)) return { ok: false, error: 'It is already updating' };
  if (node.relocating) return { ok: false, error: 'It is moving to another VM' };
  if (node.starting) return { ok: false, error: 'It is still starting' };
  if (!isRunning(state, node))
    return { ok: false, error: node.stopped ? 'Start it first' : 'Restart it first' };
  return { ok: true };
}

/**
 * Whether a new version can run beside the old one: an app, or a load balancer handing over its
 * port. Not a database, a cache or a search node: one process at a time on its data.
 */
export function canRunBeside(node: DeepReadonly<SimNode>): boolean {
  return node.type === 'appServer' || node.type === 'loadBalancer';
}

/**
 * Deploy the latest release, the best way unlocked (D189): the component stops, gracefully or not,
 * then starts on it, or the new version starts beside the old one and takes over. Without the
 * memory for two on its VM, it stops gracefully instead.
 */
export function deployRelease(state: SimState, nodeId: NodeId): Result {
  const check = canDeploy(state, nodeId);
  if (!check.ok) return check;
  const node = state.nodes.get(nodeId) as SimNode;
  if (
    node.vmId !== null &&
    canRunBeside(node) &&
    rolloutMode(state) === 'startFirst' &&
    fitsBeside(state, node)
  )
    deployBeside(state, node, node.vmId);
  else stopFor(state, node, { kind: 'deploy' });
  return { ok: true };
}
