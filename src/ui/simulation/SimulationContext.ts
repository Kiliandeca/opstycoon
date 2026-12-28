import { createContext } from 'react';
import type { Simulation } from '../../sim';
import type { GameLoop, GameSpeed } from './gameLoop';

export interface SimulationContextValue {
  readonly simulation: Simulation;
  readonly loop: GameLoop;
  readonly speed: GameSpeed;
  readonly setSpeed: (speed: GameSpeed) => void;
  /** Save, and go back to the main menu (D205). */
  readonly exitToMenu: () => void;
}

export const SimulationContext = createContext<SimulationContextValue | null>(null);
