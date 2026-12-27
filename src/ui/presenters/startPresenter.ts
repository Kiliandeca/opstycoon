import { isUpdatingBeside, SIM_CONFIG, startSeconds, type ReadonlySimNode, type Vm } from '../../sim';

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
  readonly label: 'Draining' | 'Stopping' | 'Installing' | 'Starting' | 'Restarting';
  /**
   * Until it answers: the rest of the whole sequence, not only of this phase. null while it drains
   * (D189): that lasts as long as its pending requests.
   */
  readonly remaining: number | null;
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
  if (!phase || !starting) return moveProgressOf(node);
  return {
    label: LABEL[phase],
    remaining: (starting.stopping ?? 0) + (starting.installing ?? 0) + starting.remaining,
    total: (starting.beforeStart ?? 0) + starting.total,
  };
}

/**
 * A move that keeps the old copy serving (D155's upgrades, D163): it installs on the new VM, then
 * with "install first" stops and starts there, or with "start first" starts there while still
 * serving. Same single bar as any move (D157), over the whole sequence; null otherwise.
 */
export type MovePhase = 'draining' | 'installing' | 'starting';

export function movePhaseOf(node: ReadonlySimNode): MovePhase | null {
  const move = node.relocating;
  if (node.up && node.draining) return 'draining';
  if (!node.up || !move) return null;
  return move.installing !== undefined ? 'installing' : move.starting ? 'starting' : null;
}

const DRAINING = { label: 'Draining', remaining: null, total: 0 } as const;

function moveProgressOf(node: ReadonlySimNode): StartProgress | null {
  const move = node.relocating;
  const phase = movePhaseOf(node);
  if (phase === 'draining') return DRAINING;
  if (!move || !phase) return null;
  const { installSeconds, moveStopSeconds } = SIM_CONFIG.resources;
  const start = startSeconds(node);
  const installing = move.installing ?? 0;
  // Install first stops the old copy before the new one starts; start first never stops serving.
  const stop = move.mode === 'installFirst' ? moveStopSeconds : 0;
  const startLeft = move.starting ? move.starting.remaining : start;
  return {
    label: phase === 'installing' ? 'Installing' : 'Starting',
    remaining: installing + stop + startLeft,
    // An update beside the old version has nothing to install (D185).
    total: (isUpdatingBeside(node) ? 0 : installSeconds) + stop + (move.starting?.total ?? start),
  };
}

/** The VM's centered button while it stops for a resize, then boots (D123, D116). */
export interface BootProgress {
  readonly label: 'Draining' | 'Stopping' | 'Booting';
  /** Until it's up: the rest of the stop and the boot; null while it drains (D189). */
  readonly remaining: number | null;
  readonly total: number;
}

/**
 * One bar over a resize's stop and boot (D160), like a component's start (D157): its text names
 * the phase, its countdown runs to when the VM is up. A reboot without a stop is its boot alone.
 */
export function bootProgressOf(vm: Readonly<Vm>): BootProgress | null {
  const boot = SIM_CONFIG.resources.vmBootSeconds;
  if (vm.draining) return DRAINING;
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

/** Seconds until a dead VM reboots on its own (D167), or null: up, booting, or not unlocked. */
export function autoRebootSeconds(vm: Readonly<Vm> | undefined): number | null {
  return vm?.autoReboot ? Math.max(1, Math.ceil(vm.autoReboot.remaining)) : null;
}
