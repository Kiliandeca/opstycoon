import { describe, expect, it } from 'vitest';
import { SIM_CONFIG } from '../config';
import { parseSave } from '../save';
import type { Simulation } from '../simulation';
import type { SimState } from '../types';
import { streamWrite } from './replication';
import { run, runUntilStarted, starterSim, ROUND_TRIP_SECONDS } from '../testing';

/** Step `seconds` and count the replication packets that started during it (D079). */
function countStreamed(sim: Simulation, seconds: number): number {
  const step = SIM_CONFIG.tickSeconds / SIM_CONFIG.hopSeconds;
  let started = 0;
  for (let i = 0; i < Math.round(seconds / SIM_CONFIG.tickSeconds); i++) {
    sim.step();
    // A packet streamed this tick has moved exactly one step.
    started += sim.getState().replicationPackets.filter((packet) => packet.progress === step).length;
  }
  return started;
}

describe('replication packets (D079)', () => {
  it('counts every write in the line rate, but sends at most one packet per spacing (D080)', () => {
    const sim = starterSim();
    const state = sim.getState() as unknown as SimState;
    const primary = state.nodes.get('pg-1');
    if (!primary) throw new Error('pg-1 missing');
    state.replicationPackets = [];
    for (let i = 0; i < 5; i++) streamWrite(state, primary);
    expect(state.replicationCounters.get('pg-2')).toBeGreaterThanOrEqual(5);
    expect(state.replicationPackets.filter((packet) => packet.to === 'pg-2')).toHaveLength(1);

    // Once the last packet has moved a spacing along the line, the next write sends a new one.
    const [first] = state.replicationPackets;
    if (first) first.progress = SIM_CONFIG.replication.minPacketSpacing;
    streamWrite(state, primary);
    expect(state.replicationPackets).toHaveLength(2);
  });

  it('keeps the dots on a busy line apart', () => {
    const sim = starterSim();
    sim.dispatch({ type: 'setWebsiteUsers', nodeId: 'website', users: SIM_CONFIG.website.maxUsers });
    const step = SIM_CONFIG.tickSeconds / SIM_CONFIG.hopSeconds;
    for (let i = 0; i < 600; i++) {
      sim.step();
      const progress = sim
        .getState()
        .replicationPackets.map((packet) => packet.progress)
        .sort((a, b) => a - b);
      for (let j = 1; j < progress.length; j++) {
        expect((progress[j] ?? 0) - (progress[j - 1] ?? 0)).toBeGreaterThanOrEqual(
          SIM_CONFIG.replication.minPacketSpacing - step / 2,
        );
      }
    }
  });

  it('flows from the primary to the replica, and shows the rate on the replica line', () => {
    const sim = starterSim();
    run(sim, ROUND_TRIP_SECONDS);
    const state = sim.getState();
    expect(state.replicationPackets.length).toBeGreaterThan(0);
    for (const packet of state.replicationPackets) {
      expect(packet).toMatchObject({ from: 'pg-1', to: 'pg-2' });
    }
    expect(state.replicationRates.get('pg-2')).toBeGreaterThan(0);
  });

  it('sends nothing to a replica that is down, and drops what was on the way', () => {
    const sim = starterSim();
    run(sim, 3);
    sim.dispatch({ type: 'setNodeUp', nodeId: 'pg-2', up: false });
    expect(countStreamed(sim, 3)).toBe(0);
    expect(sim.getState().replicationPackets).toEqual([]);
  });

  it('streams from the new primary after a promotion', () => {
    const sim = starterSim();
    run(sim, 2);
    sim.dispatch({ type: 'setNodeUp', nodeId: 'pg-1', up: false });
    sim.dispatch({ type: 'promote', nodeId: 'pg-2' });
    sim.dispatch({ type: 'setNodeUp', nodeId: 'pg-1', up: true });
    runUntilStarted(sim);
    // Look over a few seconds: at any one instant the line can be empty between writes.
    const seen: { from: string; to: string }[] = [];
    for (let i = 0; i < 3 / SIM_CONFIG.tickSeconds; i++) {
      sim.step();
      seen.push(...sim.getState().replicationPackets);
    }
    expect(seen.length).toBeGreaterThan(0);
    for (const packet of seen) expect(packet).toMatchObject({ from: 'pg-2', to: 'pg-1' });
  });

  it('keeps the stream in flight in a save', () => {
    const sim = starterSim();
    run(sim, 3);
    const parsed = parseSave(JSON.stringify(sim.save()));
    if (!parsed.ok) throw new Error(parsed.error);
    expect(parsed.save.world.replicationPackets).toEqual(sim.getState().replicationPackets);
  });
});
