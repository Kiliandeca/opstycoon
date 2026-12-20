import { SIM_CONFIG, type ReadonlySimNode, type Vm } from '../../sim';

/**
 * Where a component is in its start (D111): a move's stop on its old VM (D155), an install on its
 * VM (D155, D156), then the start itself, or a restart after the OOM killer.
 */
export type StartPhase = 'stopping' | 'installing' | 'starting' | 'restarting';

/** Its start phase, or null when it isn't starting or still waits after an OOM kill (D114). */
export function startPhaseOf(node: ReadonlySimNode): StartPhase | null {
  const starting = node.starting;
  if (!node.up || !starting || (starting.waiting ?? 0) > 0) return null;
  if (starting.stopping !== undefined) return 'stopping';
  if (starting.installing !== undefined) return 'installing';
  return starting.kind === 'restart' ? 'restarting' : 'starting';
}

/** The centered button while it starts: its text and countdown, in game seconds (D095, D110). */
export interface StartProgress {
  readonly label: 'Stopping' | 'Installing' | 'Starting' | 'Restarting';
  /** Until it answers: the rest of the whole sequence, not only of this phase. */
  readonly remaining: number;
  /** The whole sequence: a move's stop, an install and the start (D157). */
  readonly total: number;
}

const LABEL: Record<StartPhase, StartProgress['label']> = {
  stopping: 'Stopping',
  installing: 'Installing',
  starting: 'Starting',
  restarting: 'Restarting',
};

/**
 * One bar over the whole sequence (D157): a move's stop, its install and its start fill the same
 * button, and its text names the phase it's in: "Stopping", "Installing", then "Starting". A new
 * component reads "Installing", then "Starting".
 */
export function startProgressOf(node: ReadonlySimNode): StartProgress | null {
  const phase = startPhaseOf(node);
  const starting = node.starting;
  if (!phase || !starting) return null;
  return {
    label: LABEL[phase],
    remaining: (starting.stopping ?? 0) + (starting.installing ?? 0) + starting.remaining,
    total: (starting.beforeStart ?? 0) + starting.total,
  };
}

/** The VM's centered button while it stops for a resize, then boots (D123, D116). */
export interface BootProgress {
  readonly label: 'Stopping' | 'Booting';
  /** Until it's up: the rest of the stop and the boot. */
  readonly remaining: number;
  readonly total: number;
}

/**
 * One bar over a resize's stop and boot (D160), like a component's start (D157): its text names
 * the phase, its countdown runs to when the VM is up. A reboot without a stop is its boot alone.
 */
export function bootProgressOf(vm: Readonly<Vm>): BootProgress | null {
  const boot = SIM_CONFIG.resources.vmBootSeconds;
  if (vm.stopping) {
    return { label: 'Stopping', remaining: vm.stopping.remaining + boot, total: vm.stopping.total + boot };
  }
  if (vm.booting) {
    return {
      label: 'Booting',
      remaining: vm.booting.remaining,
      total: (vm.booting.afterStop ?? 0) + vm.booting.total,
    };
  }
  return null;
}
