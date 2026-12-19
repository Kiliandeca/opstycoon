import type { Node } from '@xyflow/react';
import type { ReadonlySimState, VmId } from '../../sim';
import { presentVmUsage } from '../presenters/vmPresenter';

/** `rev` changes whenever the VM or anything running on it changes, so the box re-renders. */
export type VmNodeData = { vmId: VmId; rev: string };
export type VmFlowNode = Node<VmNodeData, 'vm'>;

function revOf(state: ReadonlySimState, vmId: VmId): string {
  const vm = state.vms.get(vmId);
  let rev = `${vm?.rev ?? 0}`;
  for (const node of state.nodes.values()) if (node.vmId === vmId) rev += `|${node.id}:${node.rev}`;
  // CPU changes every metrics window (D103): redraw the box when its bars move.
  const usage = presentVmUsage(state, vmId);
  if (usage) rev += `|${usage.cpuPercent}:${usage.cpuLevel}:${usage.memoryPercent}`;
  return rev;
}

/** VM boxes of the infrastructure view (D039), keeping unchanged ones and React Flow's own fields. */
export function syncVmNodes(previous: VmFlowNode[], state: ReadonlySimState): VmFlowNode[] {
  const byId = new Map(previous.map((node) => [node.id, node]));
  let changed = previous.length !== state.vms.size;
  const next: VmFlowNode[] = [];
  for (const vm of state.vms.values()) {
    const old = byId.get(vm.id);
    const rev = revOf(state, vm.id);
    const samePosition = old?.position.x === vm.position.x && old.position.y === vm.position.y;
    if (old && samePosition && old.data.rev === rev) {
      next.push(old);
      continue;
    }
    changed = true;
    const position = { x: vm.position.x, y: vm.position.y };
    const data = { vmId: vm.id, rev };
    next.push(old ? { ...old, position, data } : { id: vm.id, type: 'vm', position, data });
  }
  return changed ? next : previous;
}
