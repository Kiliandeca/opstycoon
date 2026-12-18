import { createContext } from 'react';
import type { Simulation } from '../../sim';
import type { GameLoop, GameSpeed } from './gameLoop';
import type { RepairQueue } from './repairs';

export interface SimulationContextValue {
  readonly simulation: Simulation;
  readonly loop: GameLoop;
  readonly repairs: RepairQueue;
  readonly speed: GameSpeed;
  readonly setSpeed: (speed: GameSpeed) => void;
}

export const SimulationContext = createContext<SimulationContextValue | null>(null);
