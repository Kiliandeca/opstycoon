import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Simulation } from '../../sim';
import type { OpenGame } from '../menu/openGame';
import { readHistory, writeGame, writeHistory } from '../saves';
import { GameLoop, type GameSpeed } from './gameLoop';
import { SimulationContext } from './SimulationContext';

/** Until the game's save replaces it. */
const SEED = 2026;
/** How often the world is autosaved (D028); it's also saved when the page is hidden or closed. */
const AUTOSAVE_INTERVAL_MS = 5000;

interface Props {
  readonly children: ReactNode;
  /** The game to play, saved as it goes (D028, D205). */
  readonly game: OpenGame;
  readonly onExit: () => void;
}

/** Owns the simulation of one game and its loop, for as long as it's played. */
export function SimulationProvider({ children, game, onExit }: Props) {
  const [runtime] = useState(() => {
    const simulation = new Simulation({ seed: SEED });
    simulation.dispatch({ type: 'loadSave', save: game.save });
    // The graphs come back too, if stored with this very autosave (D147).
    const history = readHistory(game.id);
    if (history) simulation.dispatch({ type: 'restoreHistory', history });
    return { simulation, loop: new GameLoop(simulation) };
  });
  const { id, name } = game;

  const save = useCallback(() => {
    writeGame({ id, name }, runtime.simulation.save());
    writeHistory(id, runtime.simulation.getState());
  }, [runtime, id, name]);

  useEffect(() => {
    // Tabs playing the same game share its autosave. Only a tab the player has actually looked at
    // writes it, so a forgotten background tab can't overwrite the world they're playing in another.
    let seenByPlayer = document.visibilityState === 'visible';
    const saveIfSeen = () => {
      if (seenByPlayer) save();
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') seenByPlayer = true;
      else saveIfSeen();
    };
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') saveIfSeen();
    }, AUTOSAVE_INTERVAL_MS);
    window.addEventListener('pagehide', saveIfSeen);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('pagehide', saveIfSeen);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [save]);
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
  const exitToMenu = useCallback(() => {
    save();
    onExit();
  }, [save, onExit]);

  const value = useMemo(
    () => ({ ...runtime, speed, setSpeed, exitToMenu }),
    [runtime, speed, setSpeed, exitToMenu],
  );
  return <SimulationContext.Provider value={value}>{children}</SimulationContext.Provider>;
}
