import { markChanged, markTopologyChanged, markVmChanged } from './changes';
import { clusterMembers, isSql } from './clusters';
import { SIM_CONFIG } from './config';
import { drainVm } from './rollouts';
import { beginMove, beginStart } from './starts';
import { canAffordResize, canAffordVm } from './systems/money';
import { isSizeUnlocked, isUnlocked } from './techTree';
import type { DeepReadonly, NodeId, Position, SimNode, SimState, Vm, VmId, VmSizeId } from './types';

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
  if (!node.up || node.starting) return false;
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
  readonly size?: VmSizeId;
  /** It's provisioned, then boots, before it's up (D201). Omitted: up at once, as in a scenario or a save. */
  readonly boot?: boolean;
}

export function createVm(state: SimState, options: CreateVmOptions = {}): Vm {
  let index = ++state.ids.nextVm;
  while (!options.id && state.vms.has(`vm-${index}`)) index = ++state.ids.nextVm;
  const id = options.id ?? `vm-${index}`;
  const vm: Vm = {
    id,
    name: options.name ?? uniqueName(state, `vm-${index}`),
    position: options.position ?? freeSlot(state),
    up: !options.boot,
    size: options.size ?? SIM_CONFIG.resources.defaultVmSize,
    rev: 0,
  };
  if (options.boot) {
    const { vmBootSeconds: seconds, vmProvisionSeconds: provisioning } = SIM_CONFIG.resources;
    vm.booting = { remaining: seconds, total: seconds, afterStop: provisioning, provisioning };
  }
  state.vms.set(id, vm);
  markTopologyChanged(state);
  return vm;
}

/**
 * The VMs "Random" draws from (D050): the running ones, or when none runs, those that will be up
 * shortly (D201), so a second component doesn't get a second new VM. Empty: it takes a new one.
 */
export function randomHosts(state: DeepReadonly<Pick<SimState, 'vms'>>): DeepReadonly<Vm>[] {
  const vms = [...state.vms.values()];
  const running = vms.filter((vm) => vm.up);
  return running.length > 0 ? running : vms.filter((vm) => vm.booting || vm.stopping);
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

/**
 * Resize a VM (D105, D118): free, but its running cost changes (D179). Like a cloud resize, a running VM is stopped,
 * then boots with its new size, then its components start (D116). A down VM just changes size.
 */
export function setVmSize(state: SimState, vmId: VmId, size: VmSizeId): Result {
  const vm = state.vms.get(vmId);
  if (!vm) return error('Unknown VM');
  if (!SIM_CONFIG.resources.vmSizes.some((known) => known.id === size)) return error('Unknown VM size');
  // Bigger sizes are unlocked in the tech tree (D164); a VM keeps a size it already has.
  if (size !== vm.size && !isSizeUnlocked(state, size))
    return error('Unlock this size in the Tech tab first');
  if (vm.size === size) return OK;
  const affordable = canAffordResize(state, vm.size, size);
  if (!affordable.ok) return affordable;
  if (vm.draining) return error('It is already stopping');
  if (drainVm(state, vm, { kind: 'resize', size })) return OK;
  resize(state, vm, size);
  return OK;
}

function resize(state: SimState, vm: Vm, size: VmSizeId): void {
  vm.size = size;
  // Not there yet (D201): it is provisioned with the new size.
  if (vm.booting?.provisioning !== undefined) {
    markVmChanged(state, vm);
    return;
  }
  // A running VM stops, then boots with its new size (D118, D123); a booting one starts its boot
  // over; a stopping one boots with the new size once stopped.
  if (vm.up) {
    setVmUp(state, vm.id, false);
    const seconds = SIM_CONFIG.resources.vmStopSeconds;
    vm.stopping = { remaining: seconds, total: seconds };
  } else if (vm.booting) {
    setVmUp(state, vm.id, false);
    setVmUp(state, vm.id, true);
  }
  markVmChanged(state, vm);
}

/** A VM's components are done with their requests (D189): it stops for good, or to be resized. */
export function finishVmDrain(state: SimState, vm: Vm): void {
  const then = vm.draining?.then;
  const drained = nodesOnVm(state, vm.id).filter((node) => node.draining);
  if (then?.kind === 'resize') resize(state, vm, then.size);
  else {
    setVmUp(state, vm.id, false);
    vm.stopped = true;
  }
  // Out of the load balancers until they answer again.
  for (const node of drained) node.drained = true;
}

export function moveVm(state: SimState, vmId: VmId, position: Position): Result {
  const vm = state.vms.get(vmId);
  if (!vm) return error('Unknown VM');
  vm.position = position;
  markVmChanged(state, vm);
  return OK;
}

/** The player stops a VM on purpose (D187): everything on it stops, and Auto reboot leaves it down. Gracefully once unlocked (D189). */
export function stopVm(state: SimState, vmId: VmId): Result {
  const vm = state.vms.get(vmId);
  if (vm && !vm.up && !vm.booting && !vm.stopping) return error('It is already down');
  if (vm?.draining?.then.kind === 'stop') return error('It is already stopping');
  if (vm?.booting?.provisioning !== undefined) return error('It is still being provisioned');
  if (vm && drainVm(state, vm, { kind: 'stop' })) return OK;
  const result = setVmUp(state, vmId, false);
  if (vm && result.ok) vm.stopped = true;
  return result;
}

/**
 * Kill or reboot a VM (D038, D116). Down: everything on it stops answering. Up: it boots first
 * (`vmBootSeconds` of game time), then what was running on it starts again; a component killed on
 * its own stays down.
 */
export function setVmUp(state: SimState, vmId: VmId, up: boolean): Result {
  const vm = state.vms.get(vmId);
  if (!vm) return error('Unknown VM');
  if (up) {
    // A stopping VM boots on its own once stopped (D123).
    if (vm.up || vm.booting || vm.stopping) return OK;
    if (vm.suspended) {
      const affordable = canAffordVm(state, vm.size, vmId);
      if (!affordable.ok) return affordable;
      delete vm.suspended;
    }
    delete vm.autoReboot;
    delete vm.stopped;
    const seconds = SIM_CONFIG.resources.vmBootSeconds;
    vm.booting = { remaining: seconds, total: seconds };
    markVmChanged(state, vm);
    return OK;
  }
  if (!vm.up && !vm.booting && !vm.stopping) return OK;
  vm.up = false;
  delete vm.booting;
  delete vm.stopping;
  delete vm.draining;
  // Its components stop, and so does a move that kept serving from here (D155's upgrades).
  for (const node of nodesOnVm(state, vmId)) {
    delete node.starting;
    delete node.relocating;
    delete node.draining;
    // A crash: the load balancers find out by their checks. What the player stopped stays out.
    if (node.up) delete node.drained;
  }
  markVmChanged(state, vm);
  return OK;
}

/**
 * Advance VM stops and boots by `dt` of game time (D116, D123): a stopped VM starts booting, a
 * booted VM is up, and its components start. A dead VM waits, then boots, with Auto reboot (D167).
 */
export function advanceBoots(state: SimState, dt: number): void {
  for (const vm of state.vms.values()) {
    const stopping = vm.stopping;
    if (stopping) {
      stopping.remaining -= dt;
      if (stopping.remaining > 1e-9) continue;
      delete vm.stopping;
      const seconds = SIM_CONFIG.resources.vmBootSeconds;
      vm.booting = { remaining: seconds, total: seconds, afterStop: stopping.total };
      markVmChanged(state, vm);
      continue;
    }
    const booting = vm.booting;
    if (!booting) {
      if (!vm.up && !vm.suspended && !vm.stopped) advanceAutoReboot(state, vm, dt);
      continue;
    }
    if (booting.provisioning !== undefined) {
      booting.provisioning -= dt;
      if (booting.provisioning > 1e-9) continue;
      delete booting.provisioning;
      markVmChanged(state, vm);
      continue;
    }
    booting.remaining -= dt;
    if (booting.remaining > 1e-9) continue;
    delete vm.booting;
    delete vm.failed;
    vm.up = true;
    // Everything that was running on it starts again (D109); what crashed on its own stays down.
    for (const node of nodesOnVm(state, vm.id)) {
      demoteIfOtherPrimary(state, node);
      beginStart(state, node, 'start');
    }
    markVmChanged(state, vm);
  }
}

/**
 * Auto reboot (D167): once unlocked, a dead VM boots on its own after `vmAutoRebootSeconds`, the time
 * to notice it's dead. It doesn't matter how or when it died: one already down when the upgrade is
 * unlocked waits from then.
 */
function advanceAutoReboot(state: SimState, vm: Vm, dt: number): void {
  if (!isUnlocked(state, 'vmAutoReboot')) {
    // Unlearned while it waited (D168): it stays down.
    if (vm.autoReboot) {
      delete vm.autoReboot;
      markVmChanged(state, vm);
    }
    return;
  }
  if (!vm.autoReboot) {
    vm.autoReboot = { remaining: SIM_CONFIG.resources.vmAutoRebootSeconds };
    markVmChanged(state, vm);
  }
  vm.autoReboot.remaining -= dt;
  if (vm.autoReboot.remaining <= 1e-9) setVmUp(state, vm.id, true);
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
  if (node.draining) return error('It is finishing its requests');
  if (node.starting?.stopping !== undefined || node.relocating) return error('It is already moving');
  return OK;
}

/**
 * Move a component to another VM (D155): it stops, installs on the new VM, then starts there.
 * No longer instant (amends D037).
 */
export function setHost(state: SimState, nodeId: NodeId, vmId: VmId): Result {
  const check = canSetHost(state, nodeId, vmId);
  if (!check.ok) return check;
  const node = state.nodes.get(nodeId);
  if (!node || node.vmId === vmId) return OK;
  beginMove(state, node, vmId);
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
