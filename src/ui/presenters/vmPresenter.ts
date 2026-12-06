import { getDefinition, type ReadonlySimNode, type ReadonlySimState, type Vm, type VmId } from '../../sim';

/** What runs on a VM, for the host picker, the card and the infrastructure view (D033). */
export function nodesOnVm(state: ReadonlySimState, vmId: VmId): ReadonlySimNode[] {
  return [...state.nodes.values()].filter((node) => node.vmId === vmId);
}

/** One line naming what runs on a VM: "App 3, Redis", or "empty". */
export function vmContents(state: ReadonlySimState, vm: Readonly<Vm>): string {
  const nodes = nodesOnVm(state, vm.id);
  return nodes.length ? nodes.map((node) => node.label).join(', ') : 'empty';
}

/** VMs sorted by name, for lists. */
export function sortedVms(state: ReadonlySimState): Readonly<Vm>[] {
  return [...state.vms.values()].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
}

export function componentName(node: ReadonlySimNode): string {
  return getDefinition(node.type).displayName;
}
