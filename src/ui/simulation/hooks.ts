import { useContext, useEffect, useReducer, useRef, useSyncExternalStore } from 'react';
import type { ReadonlySimState, Simulation } from '../../sim';
import type { GameSpeed } from './gameLoop';
import { REPAIR_DURATION_MS, type RepairQueue, type RepairTarget } from './repairs';
import { SimulationContext, type SimulationContextValue } from './SimulationContext';

function useSimulationContext(): SimulationContextValue {
  const context = useContext(SimulationContext);
  if (!context) throw new Error('Simulation hooks must be used inside <SimulationProvider>');
  return context;
}

export function useSimulation(): Simulation {
  return useSimulationContext().simulation;
}

/** Re-renders the component whenever the simulation reports a visible change. */
export function useSimRevision(): number {
  const simulation = useSimulation();
  return useSyncExternalStore(simulation.subscribe, () => simulation.revision);
}

/**
 * Live read-only state; the component re-renders on every revision.
 * The object is mutated in place, so never use it as a memo dependency: use the revision instead.
 */
export function useSimState(): ReadonlySimState {
  useSimRevision();
  return useSimulation().getState();
}

/** Changes when a whole world is loaded (save, Reset, Clear); re-renders only then (D029). */
export function useWorldGeneration(): number {
  const simulation = useSimulation();
  return useSyncExternalStore(simulation.subscribe, () => simulation.getState().worldGeneration);
}

/** Run `effect` each time a whole world is loaded, not on mount. */
export function useOnWorldLoaded(effect: () => void): void {
  const generation = useWorldGeneration();
  const latest = useRef(effect);
  latest.current = effect;
  const seen = useRef(generation);
  useEffect(() => {
    if (seen.current === generation) return;
    seen.current = generation;
    latest.current();
  }, [generation]);
}

export function useGameSpeed(): [GameSpeed, (speed: GameSpeed) => void] {
  const { speed, setSpeed } = useSimulationContext();
  return [speed, setSpeed];
}

/** Run `callback` on every animation frame, after the simulation advanced. */
export function useFrame(callback: () => void): void {
  const { loop } = useSimulationContext();
  const latest = useRef(callback);
  useEffect(() => {
    latest.current = callback;
  });
  useEffect(() => loop.onFrame(() => latest.current()), [loop]);
}

export function useRepairs(): RepairQueue {
  return useSimulationContext().repairs;
}

export interface RepairState {
  /** True while the target is being repaired (D095). */
  readonly repairing: boolean;
  /** Milliseconds since the repair started (0 when not repairing): drives the fill animation. */
  readonly elapsedMs: number;
  /** Whole seconds left, for the countdown label. */
  readonly secondsLeft: number;
  /** Start repairing the target; does nothing when it's already under repair. */
  readonly start: () => void;
}

/** The repair of one node or VM: whether it's running and how far along (D095). */
export function useRepair(target: RepairTarget | null): RepairState {
  const repairs = useRepairs();
  useSyncExternalStore(repairs.subscribe, repairs.getVersion);
  // The world generation decides whether a pending repair still counts.
  useWorldGeneration();
  const startedAt = target ? repairs.startedAt(target) : null;
  const repairing = startedAt !== null;
  // Re-render a few times a second for the countdown; the fill itself is a CSS animation.
  const [, tick] = useReducer((count: number) => count + 1, 0);
  useEffect(() => {
    if (!repairing) return;
    const interval = window.setInterval(tick, 250);
    return () => window.clearInterval(interval);
  }, [repairing]);
  const elapsedMs = startedAt === null ? 0 : Math.min(REPAIR_DURATION_MS, repairs.now() - startedAt);
  return {
    repairing,
    elapsedMs,
    secondsLeft: Math.max(1, Math.ceil((REPAIR_DURATION_MS - elapsedMs) / 1000)),
    start: () => {
      if (target) repairs.start(target);
    },
  };
}

/** True while a just-finished repair of any of `targets` flashes green (D095). */
export function useJustRepaired(targets: readonly RepairTarget[]): boolean {
  const repairs = useRepairs();
  useSyncExternalStore(repairs.subscribe, repairs.getVersion);
  return targets.some((target) => repairs.justRepaired(target));
}
