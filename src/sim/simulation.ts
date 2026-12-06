import { applyCommand, type Command, type CommandResult } from './commands';
import { SIM_CONFIG } from './config';
import { Rng } from './rng';
import { createSave, type SaveFile } from './save';
import { loadScenario, type Scenario } from './scenarios/scenario';
import { createEmptyState } from './state';
import { tick } from './tick';
import type { ReadonlySimState, SimState } from './types';

export interface SimulationOptions {
  readonly seed: number;
  readonly scenario?: Scenario;
}

type Listener = () => void;

/**
 * The public entry point of the engine: owns the state, runs fixed ticks, applies commands and
 * notifies subscribers when something visible changed (state.revision).
 */
export class Simulation {
  private readonly state: SimState;
  private readonly rng: Rng;
  private readonly listeners = new Set<Listener>();
  private accumulator = 0;
  private notifiedRevision = -1;

  constructor(options: SimulationOptions) {
    this.state = createEmptyState(options.seed);
    this.rng = new Rng(this.state.rng);
    if (options.scenario) loadScenario(this.state, options.scenario);
    this.notifiedRevision = this.state.revision;
  }

  /** Read-only view of the live state. It is mutated in place; use `revision` to detect changes. */
  getState(): ReadonlySimState {
    return this.state;
  }

  get revision(): number {
    return this.state.revision;
  }

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** The whole world as a save file (D028). */
  save(): SaveFile {
    return createSave(this.state);
  }

  dispatch(command: Command): CommandResult {
    const result = applyCommand(this.state, command);
    this.notify();
    return result;
  }

  /** Run exactly one tick. */
  step(): void {
    tick(this.state, this.rng);
    this.notify();
  }

  /**
   * Advance by `seconds` of simulated time using fixed ticks; leftover time carries over.
   * Returns the number of ticks run.
   */
  advance(seconds: number): number {
    this.accumulator += seconds;
    let ticks = 0;
    while (this.accumulator >= SIM_CONFIG.tickSeconds && ticks < SIM_CONFIG.maxTicksPerAdvance) {
      tick(this.state, this.rng);
      this.accumulator -= SIM_CONFIG.tickSeconds;
      ticks++;
    }
    // Too far behind (e.g. the tab was in the background): drop the backlog instead of catching up.
    if (ticks === SIM_CONFIG.maxTicksPerAdvance) this.accumulator = 0;
    if (ticks > 0) this.notify();
    return ticks;
  }

  private notify(): void {
    if (this.state.revision === this.notifiedRevision) return;
    this.notifiedRevision = this.state.revision;
    for (const listener of this.listeners) listener();
  }
}
