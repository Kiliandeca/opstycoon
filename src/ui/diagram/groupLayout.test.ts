import { describe, expect, it } from 'vitest';
import { starterSim } from '../../sim/testing';
import { NODE_HEIGHT } from './geometry';
import { freeSlot, slotUnder } from './groupLayout';

describe('the place of a new replica (D194)', () => {
  const place = (sim: ReturnType<typeof starterSim>, nodeId: string, x: number, y: number) =>
    sim.dispatch({ type: 'moveNode', nodeId, position: { x, y } });

  it('is under the members, or elsewhere when that would cover another component', () => {
    const sim = starterSim();
    place(sim, 'app-1', 5000, 5000);
    place(sim, 'app-2', 5000, 5000 + NODE_HEIGHT + 20);
    const members = ['app-1', 'app-2'];
    const under = slotUnder(sim.getState(), members);
    expect(freeSlot(sim.getState(), members)).toEqual(under);
    place(sim, 'app-3', under.x, under.y);
    expect(freeSlot(sim.getState(), members).y).toBeLessThan(5000);
    place(sim, 'redis', 5000, 5000 - NODE_HEIGHT - 20);
    expect(freeSlot(sim.getState(), members).x).toBeGreaterThan(5000);
  });
});
