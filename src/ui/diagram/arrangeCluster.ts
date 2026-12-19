import { groupOfNode, type NodeId, type Simulation } from '../../sim';
import { clusterLayout } from './clusterLayout';

/**
 * Lay out the cluster group `nodeId` belongs to (D097), right after it formed or gained a member.
 * Does nothing for other groups, or a node in no group.
 */
export function arrangeClusterGroupOf(simulation: Simulation, nodeId: NodeId): void {
  const state = simulation.getState();
  const group = state.groups.get(nodeId) ?? groupOfNode(state.groups, nodeId);
  const layout = group && clusterLayout(state, group.members);
  if (!layout) return;
  for (const [id, position] of layout) simulation.dispatch({ type: 'moveNode', nodeId: id, position });
}
