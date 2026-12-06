import type { Simulation } from '../../sim';

export type GameSpeed = 0 | 1 | 2 | 4;
export const GAME_SPEEDS: readonly GameSpeed[] = [0, 1, 2, 4];

export interface FrameScheduler {
  request(callback: (now: number) => void): number;
  cancel(id: number): void;
}

const browserScheduler: FrameScheduler = {
  request: (callback) => requestAnimationFrame(callback),
  cancel: (id) => cancelAnimationFrame(id),
};

/** Longest real frame taken into account; longer gaps (hidden tab, debugger) are clamped. */
const MAX_FRAME_SECONDS = 0.1;

type FrameListener = () => void;

/**
 * Drives the simulation from animation frames: each frame advances simulated time by
 * real elapsed time x game speed, then notifies frame listeners (e.g. the packet renderer).
 */
export class GameLoop {
  private frameId: number | null = null;
  private lastTime: number | null = null;
  private speed: GameSpeed = 1;
  private readonly listeners = new Set<FrameListener>();

  constructor(
    private readonly simulation: Simulation,
    private readonly scheduler: FrameScheduler = browserScheduler,
  ) {}

  start(): void {
    if (this.frameId !== null) return;
    this.frameId = this.scheduler.request(this.frame);
  }

  stop(): void {
    if (this.frameId !== null) this.scheduler.cancel(this.frameId);
    this.frameId = null;
    this.lastTime = null;
  }

  getSpeed(): GameSpeed {
    return this.speed;
  }

  setSpeed(speed: GameSpeed): void {
    this.speed = speed;
  }

  onFrame(listener: FrameListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private readonly frame = (now: number): void => {
    const elapsed = this.lastTime === null ? 0 : Math.min(MAX_FRAME_SECONDS, (now - this.lastTime) / 1000);
    this.lastTime = now;
    this.simulation.advance(elapsed * this.speed);
    for (const listener of this.listeners) listener();
    this.frameId = this.scheduler.request(this.frame);
  };
}
