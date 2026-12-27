import { fitsBeside } from '../resources';
import { stopFor } from '../rollouts';
import { deployBeside, isUpdatingBeside } from '../starts';
import { rolloutMode } from '../techTree';
import type { Result } from '../topology';
import type { AppServerNode, DeepReadonly, NodeId, SimState } from '../types';
import { isRunning } from '../vms';
import { pendingRelease } from './releases';

/** Deploying a release on an app server (D185), the best way unlocked (D189). */

type WorldView = DeepReadonly<Pick<SimState, 'nodes' | 'vms' | 'outgoing'>>;

/** Whether the latest release can be deployed on this app server right now. */
export function canDeploy(state: WorldView, nodeId: NodeId): Result {
  const node = state.nodes.get(nodeId);
  if (node?.type !== 'appServer') return { ok: false, error: 'Only an app server runs a release' };
  if (pendingRelease(state, node) === null) return { ok: false, error: 'It already runs the latest version' };
  if (node.draining) return { ok: false, error: 'It is finishing its requests' };
  if (isUpdatingBeside(node)) return { ok: false, error: 'It is already updating' };
  if (node.relocating) return { ok: false, error: 'It is moving to another VM' };
  if (node.starting) return { ok: false, error: 'It is still starting' };
  if (!isRunning(state, node))
    return { ok: false, error: node.stopped ? 'Start it first' : 'Restart it first' };
  return { ok: true };
}

/**
 * Deploy the latest release, the best way unlocked (D189): the app server stops, gracefully or not,
 * then starts on it, or the new version starts beside the old one and takes over. Without the
 * memory for two on its VM, it stops gracefully instead.
 */
export function deployRelease(state: SimState, nodeId: NodeId): Result {
  const check = canDeploy(state, nodeId);
  if (!check.ok) return check;
  const node = state.nodes.get(nodeId) as AppServerNode;
  if (node.vmId !== null && rolloutMode(state) === 'startFirst' && fitsBeside(state, node))
    deployBeside(state, node, node.vmId);
  else stopFor(state, node, { kind: 'deploy' });
  return { ok: true };
}
