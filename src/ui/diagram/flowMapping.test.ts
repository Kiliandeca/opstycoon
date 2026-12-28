import { describe, expect, it } from 'vitest';
import { testSimulation } from '../../sim/testing';
import { Simulation } from '../../sim';
import { starterScenario } from '../../sim/scenarios/starter';
import { syncFlowEdges } from './flowMapping';
import { replicationPoint } from './geometry';

const links = (sim: Simulation) =>
  syncFlowEdges([], sim.getState())
    .filter((edge) => edge.type === 'link')
    .map((edge) => ({
      source: edge.source,
      target: edge.target,
      replica: (edge.data as { replica: string }).replica,
    }));

describe('deleted wires (D197)', () => {
  const dashed = (sim: Simulation) =>
    syncFlowEdges([], sim.getState()).filter((edge) => edge.type === 'stale');

  it('are drawn dashed while in use, once per collapsed group', () => {
    const sim = testSimulation({ seed: 42, scenario: starterScenario });
    for (let i = 0; i < 1200; i++) sim.step();
    expect(sim.dispatch({ type: 'group', items: ['app-1', 'app-2'] })).toEqual({ ok: true });
    const groupId = [...sim.getState().groups.keys()][0] as string;
    // Deletes both members' wires (D065).
    sim.dispatch({ type: 'disconnect', edgeId: 'lb->app-1' });
    expect(dashed(sim).map(({ source, target }) => [source, target])).toEqual([['lb', groupId]]);
    for (let i = 0; i < 1200; i++) sim.step();
    expect(dashed(sim)).toHaveLength(0);
  });
});

describe('cluster lines of collapsed groups (D096)', () => {
  it('hides lines inside a collapsed group and draws lines to the outside from the stack', () => {
    const sim = testSimulation({ seed: 42, scenario: starterScenario });
    expect(sim.dispatch({ type: 'group', items: ['es-2', 'es-3'] })).toEqual({ ok: true });
    const groupId = [...sim.getState().groups.keys()][0] as string;
    const esLinks = links(sim).filter((link) =>
      [link.source, link.target].some((id) => id.startsWith('es-') || id === groupId),
    );
    // es-1 to each member is one line to the stack; es-2 to es-3 is hidden. Deleting it detaches es-1.
    expect(esLinks).toHaveLength(1);
    expect([esLinks[0]?.source, esLinks[0]?.target].sort()).toEqual(['es-1', groupId].sort());
    expect(esLinks[0]?.replica).toBe('es-1');

    sim.dispatch({ type: 'setGroupExpanded', groupId, expanded: true });
    expect(links(sim).filter((link) => link.source.startsWith('es-'))).toHaveLength(3);
  });

  it('hides packets between two members of one stack', () => {
    const sim = testSimulation({ seed: 42, scenario: starterScenario });
    sim.dispatch({ type: 'group', items: ['pg-1', 'pg-2'] });
    const state = sim.getState();
    expect(replicationPoint(state, { from: 'pg-1', to: 'pg-2', progress: 0.5 })).toBeNull();
    expect(replicationPoint(state, { from: 'pg-1', to: 'pg-3', progress: 0.5 })).not.toBeNull();
  });
});
