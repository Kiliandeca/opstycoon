import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Simulation, starterScenario, type Scenario } from '../../sim';
import { readAutosave, readHistory, writeAutosave, writeHistory } from '../saves';
import { GameLoop, type GameSpeed } from './gameLoop';
import { SimulationContext } from './SimulationContext';

/** Fixed default seed: every session starts identically, which makes bugs reproducible. */
const DEFAULT_SEED = 2026;
/** How often the world is autosaved (D028); it's also saved when the page is hidden or closed. */
const AUTOSAVE_INTERVAL_MS = 5000;

interface Props {
  readonly children: ReactNode;
  readonly seed?: number;
  readonly scenario?: Scenario;
  /** Restore the autosave on start and keep saving (D028). */
  readonly autosave?: boolean;
}

/** Owns the simulation and its game loop for the lifetime of the app. */
export function SimulationProvider({
  children,
  seed = DEFAULT_SEED,
  scenario = starterScenario,
  autosave = true,
}: Props) {
  const [runtime] = useState(() => {
    const simulation = new Simulation({ seed, scenario });
    // Resume silently where the player left off (D028).
    const saved = autosave ? readAutosave() : null;
    if (saved) {
      simulation.dispatch({ type: 'loadSave', save: saved });
      // The graphs come back too, if stored with this very autosave (D147).
      const history = readHistory();
      if (history) simulation.dispatch({ type: 'restoreHistory', history });
    }
    return { simulation, loop: new GameLoop(simulation) };
  });

  useEffect(() => {
    if (!autosave) return;
    // All tabs share one autosave. Only a tab the player has actually looked at writes it, so a
    // forgotten background tab can't overwrite the world they're playing in another tab.
    let seenByPlayer = document.visibilityState === 'visible';
    const save = () => {
      if (!seenByPlayer) return;
      writeAutosave(runtime.simulation.save());
      writeHistory(runtime.simulation.getState());
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') seenByPlayer = true;
      else save();
    };
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') save();
    }, AUTOSAVE_INTERVAL_MS);
    window.addEventListener('pagehide', save);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('pagehide', save);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [runtime, autosave]);
  const [speed, setSpeedState] = useState<GameSpeed>(runtime.loop.getSpeed());

  useEffect(() => {
    runtime.loop.start();
    return () => runtime.loop.stop();
  }, [runtime]);

  const setSpeed = useCallback(
    (next: GameSpeed) => {
      runtime.loop.setSpeed(next);
      setSpeedState(next);
    },
    [runtime],
  );

  const value = useMemo(() => ({ ...runtime, speed, setSpeed }), [runtime, speed, setSpeed]);
  return <SimulationContext.Provider value={value}>{children}</SimulationContext.Provider>;
}
