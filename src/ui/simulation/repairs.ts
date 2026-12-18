import type { NodeId, Simulation, VmId } from '../../sim';

/** How long a repair takes, in real time: the game speed and pause don't change it (D095). */
export const REPAIR_DURATION_MS = 5000;

/** How long a repaired node or VM flashes its outline green once it's back (D095). */
export const REPAIRED_FLASH_MS = 1100;

export type RepairTarget =
  | { readonly kind: 'node'; readonly id: NodeId }
  | { readonly kind: 'vm'; readonly id: VmId };

/** Real-time clock, injectable so tests can drive it. */
export interface RepairClock {
  now(): number;
  setTimeout(callback: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

const browserClock: RepairClock = {
  now: () => performance.now(),
  setTimeout: (callback, ms) => window.setTimeout(callback, ms),
  clearTimeout: (handle) => window.clearTimeout(handle as number),
};

interface Pending {
  readonly startedAt: number;
  readonly generation: number;
  readonly handle: unknown;
}

const keyOf = (target: RepairTarget) => `${target.kind}:${target.id}`;

/**
 * Repairs in progress (D095). A repair runs for REPAIR_DURATION_MS of real time, can't be cancelled,
 * and then brings the node or VM back with the same command an instant repair used to send. It's a
 * UI-side timer, not world state: it isn't saved, and loading another world drops it.
 */
export class RepairQueue {
  private readonly pending = new Map<string, Pending>();
  /** When each recent repair finished, while its green flash shows. */
  private readonly finished = new Map<string, number>();
  private readonly listeners = new Set<() => void>();
  private version = 0;

  constructor(
    private readonly simulation: Simulation,
    private readonly clock: RepairClock = browserClock,
  ) {}

  /** Start repairing; false when that target is already being repaired. */
  start(target: RepairTarget): boolean {
    const key = keyOf(target);
    if (this.startedAt(target) !== null) return false;
    const generation = this.simulation.getState().worldGeneration;
    const handle = this.clock.setTimeout(() => this.finish(key, target), REPAIR_DURATION_MS);
    this.pending.set(key, { startedAt: this.clock.now(), generation, handle });
    this.changed();
    return true;
  }

  /** When the repair of `target` started (clock time), or null when it isn't being repaired. */
  startedAt(target: RepairTarget): number | null {
    const entry = this.pending.get(keyOf(target));
    if (!entry || entry.generation !== this.simulation.getState().worldGeneration) return null;
    return entry.startedAt;
  }

  /** True for REPAIRED_FLASH_MS after the repair of `target` brought it back. */
  justRepaired(target: RepairTarget): boolean {
    const finishedAt = this.finished.get(keyOf(target));
    return finishedAt !== undefined && this.clock.now() - finishedAt < REPAIRED_FLASH_MS;
  }

  now(): number {
    return this.clock.now();
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  readonly getVersion = (): number => this.version;

  private finish(key: string, target: RepairTarget): void {
    const entry = this.pending.get(key);
    this.pending.delete(key);
    // A world loaded meanwhile (save, Reset, Clear) has nothing to do with this repair.
    if (entry && entry.generation === this.simulation.getState().worldGeneration) {
      if (target.kind === 'node')
        this.simulation.dispatch({ type: 'setNodeUp', nodeId: target.id, up: true });
      else this.simulation.dispatch({ type: 'setVmUp', vmId: target.id, up: true });
      const finishedAt = this.clock.now();
      this.finished.set(key, finishedAt);
      this.clock.setTimeout(() => {
        if (this.finished.get(key) === finishedAt) this.finished.delete(key);
        this.changed();
      }, REPAIRED_FLASH_MS);
    }
    this.changed();
  }

  private changed(): void {
    this.version += 1;
    for (const listener of this.listeners) listener();
  }
}
