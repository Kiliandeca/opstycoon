import { describe, expect, it } from 'vitest';
import { Simulation, type Position } from '../../sim';
import { starterScenario } from '../../sim/scenarios/starter';
import { run, testSimulation } from '../../sim/testing';
import { clusterLayout } from './clusterLayout';
import { NODE_HEIGHT, NODE_WIDTH } from './nodeSize';

function starter(): Simulation {
  const sim = testSimulation({ seed: 42, scenario: starterScenario });
  run(sim, 1); // the Elasticsearch cluster elects its master
  return sim;
}

/** True when no two cards overlap. */
function apart(positions: readonly Position[]): boolean {
  return positions.every((a, i) =>
    positions
      .slice(i + 1)
      .every((b) => Math.abs(a.x - b.x) >= NODE_WIDTH || Math.abs(a.y - b.y) >= NODE_HEIGHT),
  );
}

describe('cluster group layout (D097)', () => {
  it('puts Elasticsearch nodes on a ring, the master on top, without overlap', () => {
    const sim = starter();
    const es = sim.getState().nodes.get('es-1');
    const cluster = es?.type === 'elasticsearch' ? es.cluster : '';
    const master = sim.getState().searchClusters.get(cluster)?.master;
    const layout = clusterLayout(sim.getState(), ['es-1', 'es-2', 'es-3']);
    if (!layout || !master) throw new Error('no layout');
    const positions = [...layout.values()];
    expect(apart(positions)).toBe(true);
    const top = Math.min(...positions.map((p) => p.y));
    expect(layout.get(master)?.y).toBe(top);
    // A triangle: the two others share a row below the master.
    const others = [...layout].filter(([id]) => id !== master).map(([, p]) => p.y);
    expect(others[0]).toBe(others[1]);
  });

  it('puts a SQL primary on the left and its replicas fanned out on its right', () => {
    const sim = starter();
    const layout = clusterLayout(sim.getState(), ['pg-2', 'pg-1']);
    if (!layout) throw new Error('no layout');
    const primary = layout.get('pg-1') as Position;
    const replica = layout.get('pg-2') as Position;
    expect(replica.x).toBeGreaterThanOrEqual(primary.x + NODE_WIDTH);
    expect(replica.y).toBe(primary.y);
  });

  it('keeps the group where it was: its top-left corner stays', () => {
    const sim = starter();
    const before = ['es-1', 'es-2', 'es-3'].map((id) => sim.getState().nodes.get(id)?.position as Position);
    const layout = clusterLayout(sim.getState(), ['es-1', 'es-2', 'es-3']);
    const after = [...(layout?.values() ?? [])];
    expect(Math.min(...after.map((p) => p.x))).toBe(Math.min(...before.map((p) => p.x)));
    expect(Math.min(...after.map((p) => p.y))).toBe(Math.min(...before.map((p) => p.y)));
  });

  it('leaves other kinds alone', () => {
    expect(clusterLayout(starter().getState(), ['app-1', 'app-2'])).toBeNull();
  });
});
