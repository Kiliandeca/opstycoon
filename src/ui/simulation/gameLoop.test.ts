import { describe, expect, it } from 'vitest';
import { testSimulation } from '../../sim/testing';
import { SIM_CONFIG } from '../../sim';
import { GameLoop, type FrameScheduler } from './gameLoop';

/** Scheduler driven by the test: call `frame(ms)` to run the pending callback. */
function manualScheduler() {
  let pending: ((now: number) => void) | null = null;
  const scheduler: FrameScheduler = {
    request: (callback) => {
      pending = callback;
      return 1;
    },
    cancel: () => {
      pending = null;
    },
  };
  return {
    scheduler,
    frame: (now: number) => pending?.(now),
    get isScheduled() {
      return pending !== null;
    },
  };
}

describe('GameLoop', () => {
  it('advances simulated time by real time x speed', () => {
    const sim = testSimulation({ seed: 1 });
    const clock = manualScheduler();
    const loop = new GameLoop(sim, clock.scheduler);
    loop.start();
    clock.frame(0);
    clock.frame(50);
    expect(sim.getState().time).toBeCloseTo(0.05, 1);

    loop.setSpeed(2);
    clock.frame(100);
    expect(sim.getState().time).toBeCloseTo(0.15, 1);
  });

  it('does not advance while paused but still renders frames', () => {
    const sim = testSimulation({ seed: 1 });
    const clock = manualScheduler();
    const loop = new GameLoop(sim, clock.scheduler);
    let frames = 0;
    loop.onFrame(() => frames++);
    loop.setSpeed(0);
    loop.start();
    clock.frame(0);
    clock.frame(100);
    expect(sim.getState().tick).toBe(0);
    expect(frames).toBe(2);
  });

  it('clamps long gaps between frames', () => {
    const sim = testSimulation({ seed: 1 });
    const clock = manualScheduler();
    new GameLoop(sim, clock.scheduler).start();
    clock.frame(0);
    clock.frame(10_000);
    expect(sim.getState().time).toBeLessThanOrEqual(0.1 + SIM_CONFIG.tickSeconds);
  });

  it('stops scheduling frames after stop()', () => {
    const clock = manualScheduler();
    const loop = new GameLoop(testSimulation({ seed: 1 }), clock.scheduler);
    loop.start();
    loop.stop();
    expect(clock.isScheduled).toBe(false);
  });
});
