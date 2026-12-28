import { describe, expect, it } from 'vitest';
import { parseSave, restoreSave } from './save';
import type { Simulation } from './simulation';
import { run, runAndCollect, starterSim, twoLbScenario, testSimulation } from './testing';
import type { SimState } from './types';

const live = (sim: Simulation) => sim.getState() as SimState;
const cut = (sim: Simulation, edgeId: string) =>
  expect(sim.dispatch({ type: 'disconnect', edgeId })).toEqual({ ok: true });

describe('a deleted wire finishes its requests (D197)', () => {
  it('stays until the last response is back, and loses no request', () => {
    const sim = starterSim();
    run(sim, 20);
    const onIt = () =>
      live(sim).packets.filter((p) => [p.from, p.to].includes('lb') && [p.from, p.to].includes('app-1'));
    while (onIt().length === 0) sim.step();
    const waiting = new Set(onIt().map((p) => p.id));
    cut(sim, 'lb->app-1');
    expect(live(sim).closingEdges.has('lb->app-1')).toBe(true);
    const outcomes = runAndCollect(sim, 12);
    const finished = outcomes.filter((o) => waiting.has(o.packetId));
    expect(finished).toHaveLength(waiting.size);
    expect(outcomes.every((o) => o.result === 'served')).toBe(true);
    expect(live(sim).closingEdges.size).toBe(0);
    expect(onIt()).toHaveLength(0);
  });

  it('goes at once when nothing uses it, when wired again, and with its component', () => {
    const idle = starterSim();
    cut(idle, 'lb->app-1');
    idle.step();
    expect(live(idle).closingEdges.size).toBe(0);

    const sim = starterSim();
    run(sim, 20);
    cut(sim, 'lb->app-1');
    expect(sim.dispatch({ type: 'connect', source: 'lb', target: 'app-1' })).toEqual({ ok: true });
    expect(live(sim).closingEdges.size).toBe(0);
    cut(sim, 'lb->app-1');
    sim.dispatch({ type: 'removeNode', nodeId: 'app-1' });
    expect(live(sim).closingEdges.size).toBe(0);
  });

  it('outlives a deleted DNS record until its last cached copy and response are gone', () => {
    const sim = testSimulation({ seed: 3, scenario: twoLbScenario });
    run(sim, 20);
    cut(sim, 'website->lb-2');
    let ticks = 0;
    const cached = () => {
      const site = live(sim).nodes.get('website');
      return site?.type === 'website' && site.resolvers.some((c) => c.targets.includes('lb-2'));
    };
    while (cached()) {
      expect(live(sim).closingEdges.has('website->lb-2')).toBe(true);
      sim.step();
      if (++ticks > 60_000) throw new Error('never expired');
    }
    run(sim, 12);
    expect(live(sim).closingEdges.size).toBe(0);
  });

  it('is kept in a save', () => {
    const sim = starterSim();
    run(sim, 20);
    cut(sim, 'lb->app-1');
    const parsed = parseSave(JSON.stringify(sim.save()));
    if (!parsed.ok) throw new Error(parsed.error);
    const other = starterSim();
    restoreSave(live(other), parsed.save);
    expect([...live(other).closingEdges.keys()]).toEqual(['lb->app-1']);
  });
});
