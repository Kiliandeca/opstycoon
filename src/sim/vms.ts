import { markChanged, markTopologyChanged, markVmChanged } from './changes';
import { clusterMembers, isSql } from './clusters';
import type { DeepReadonly, NodeId, Position, SimNode, SimState, Vm, VmId } from './types';

/**
 * VMs (D033): components run on them, several may share one (D034), and when a VM goes down
 * everything on it stops (shared fate, D038). Websites are traffic sources and run on no VM (D039).
 */

export type Result = { readonly ok: true } | { readonly ok: false; readonly error: string };
const OK: Result = { ok: true };
const error = (message: string): Result => ({ ok: false, error: message });

/** Hostname rules for VM names: like a DNS label, 1 to 32 characters. */
const VM_NAME = /^[a-z0-9]([a-z0-9-]{0,30}[a-z0-9])?$/;

/** Layout of new VM boxes in the infrastructure view: a grid of free slots. */
export const VM_GRID = { columns: 4, width: 260, height: 190 } as const;

type VmView = DeepReadonly<Pick<SimState, 'nodes' | 'vms'>>;

/** True if the node answers right now: its process is up and so is its VM. */
export function isRunning(state: VmView, node: DeepReadonly<SimNode>): boolean {
  if (!node.up) return false;
  if (node.vmId === null) return true;
  return state.vms.get(node.vmId)?.up ?? false;
}

/** Nodes running on a VM, in creation order. */
export function nodesOnVm(state: SimState, vmId: VmId): SimNode[] {
  return [...state.nodes.values()].filter((node) => node.vmId === vmId);
}

function countOnVm(state: VmView, vmId: VmId): number {
  let count = 0;
  for (const node of state.nodes.values()) if (node.vmId === vmId) count++;
  return count;
}

export interface CreateVmOptions {
  readonly id?: VmId;
  readonly name?: string;
  readonly position?: Position;
}

export function createVm(state: SimState, options: CreateVmOptions = {}): Vm {
  let index = ++state.ids.nextVm;
  while (!options.id && state.vms.has(`vm-${index}`)) index = ++state.ids.nextVm;
  const id = options.id ?? `vm-${index}`;
  const vm: Vm = {
    id,
    name: options.name ?? uniqueName(state, `vm-${index}`),
    position: options.position ?? freeSlot(state),
    up: true,
    rev: 0,
  };
  state.vms.set(id, vm);
  markTopologyChanged(state);
  return vm;
}

function uniqueName(state: SimState, candidate: string): string {
  const taken = new Set([...state.vms.values()].map((vm) => vm.name));
  let name = candidate;
  let suffix = 2;
  while (taken.has(name)) name = `${candidate}-${suffix++}`;
  return name;
}

/** First grid slot with no VM box near it, so a new VM never lands on top of another. */
function freeSlot(state: SimState): Position {
  const boxes = [...state.vms.values()].map((vm) => vm.position);
  for (let slot = 0; ; slot++) {
    const x = (slot % VM_GRID.columns) * VM_GRID.width;
    const y = Math.floor(slot / VM_GRID.columns) * VM_GRID.height;
    const free = boxes.every(
      (p) => Math.abs(p.x - x) >= VM_GRID.width * 0.8 || Math.abs(p.y - y) >= VM_GRID.height * 0.8,
    );
    if (free) return { x, y };
  }
}

export function renameVm(state: SimState, vmId: VmId, name: string): Result {
  const vm = state.vms.get(vmId);
  if (!vm) return error('Unknown VM');
  const clean = name.trim().toLowerCase();
  if (!VM_NAME.test(clean))
    return error('Use 1 to 32 characters: lowercase letters, digits or "-" (not at the ends)');
  if (clean === vm.name) return OK;
  if ([...state.vms.values()].some((other) => other.name === clean))
    return error(`Another VM is already named ${clean}`);
  vm.name = clean;
  markVmChanged(state, vm);
  return OK;
}

export function moveVm(state: SimState, vmId: VmId, position: Position): Result {
  const vm = state.vms.get(vmId);
  if (!vm) return error('Unknown VM');
  vm.position = position;
  markVmChanged(state, vm);
  return OK;
}

/**
 * Kill or repair a VM (D038). Down: everything on it stops answering. Repaired: what was running
 * comes back; a component killed on its own stays down.
 */
export function setVmUp(state: SimState, vmId: VmId, up: boolean): Result {
  const vm = state.vms.get(vmId);
  if (!vm) return error('Unknown VM');
  if (vm.up === up) return OK;
  vm.up = up;
  if (up) for (const node of nodesOnVm(state, vmId)) demoteIfOtherPrimary(state, node);
  markVmChanged(state, vm);
  return OK;
}

/** Delete a VM, only when nothing runs on it, so a database can't be deleted by accident (D038). */
export function canRemoveVm(state: VmView, vmId: VmId): Result {
  const vm = state.vms.get(vmId);
  if (!vm) return error('Unknown VM');
  const count = countOnVm(state, vmId);
  if (count > 0)
    return error(
      `${vm.name} still runs ${count === 1 ? 'a component' : `${count} components`}: move ${count === 1 ? 'it' : 'them'} first`,
    );
  return OK;
}

export function removeVm(state: SimState, vmId: VmId): Result {
  const check = canRemoveVm(state, vmId);
  if (!check.ok) return check;
  state.vms.delete(vmId);
  markTopologyChanged(state);
  return OK;
}

/** Whether a component can run on a VM: not a website, and the VM exists. */
export function canSetHost(state: VmView, nodeId: NodeId, vmId: VmId): Result {
  const node = state.nodes.get(nodeId);
  if (!node) return error('Unknown node');
  if (node.vmId === null) return error('A website runs on no VM');
  if (!state.vms.has(vmId)) return error('Unknown VM');
  return OK;
}

/** Move a component to another VM. Instant for now (D037): no downtime. */
export function setHost(state: SimState, nodeId: NodeId, vmId: VmId): Result {
  const check = canSetHost(state, nodeId, vmId);
  if (!check.ok) return check;
  const node = state.nodes.get(nodeId);
  if (!node || node.vmId === vmId) return OK;
  const wasRunning = isRunning(state, node);
  node.vmId = vmId;
  if (!wasRunning && isRunning(state, node)) demoteIfOtherPrimary(state, node);
  markChanged(state, node);
  markTopologyChanged(state);
  return OK;
}

/**
 * A former primary that comes back while another primary runs comes back as a replica, as if the
 * operator rewound it (pg_rewind, or re-pointed a MySQL node at the new source) while fixing it (D031).
 */
export function demoteIfOtherPrimary(state: SimState, node: SimNode): void {
  if (!isSql(node) || node.role !== 'primary' || !isRunning(state, node)) return;
  const otherPrimary = clusterMembers(state, node.cluster).some(
    (other) => other.id !== node.id && other.role === 'primary' && isRunning(state, other),
  );
  if (otherPrimary) {
    node.role = 'replica';
    markChanged(state, node);
  }
}
