import { useContext, useEffect, useRef, useSyncExternalStore } from 'react';
import type { ReadonlySimState, Simulation } from '../../sim';
import type { GameSpeed } from './gameLoop';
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
