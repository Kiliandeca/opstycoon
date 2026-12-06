import type { SimNode, SimState, Vm } from './types';

/** Record a change the UI should re-render for. Pass the node when a specific node changed. */
export function markChanged(state: SimState, node?: SimNode): void {
  state.revision++;
  if (node) node.rev++;
}

/** Record a structural change (nodes or edges added/removed). */
export function markTopologyChanged(state: SimState): void {
  state.revision++;
  state.topologyRevision++;
}

/** Record a change to one VM, which also redraws every node running on it. */
export function markVmChanged(state: SimState, vm: Vm): void {
  vm.rev++;
  state.revision++;
  for (const node of state.nodes.values()) if (node.vmId === vm.id) node.rev++;
}
